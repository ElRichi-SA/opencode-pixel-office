// HTTP + SSE server. Uses node:http so it runs inside opencode (Bun) and under plain Node (mock/dev).

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { BusEvent, Store } from "./store.ts";
import type { AgentStyle, AuditEntry, ControlRequest, Op, TeamAgent } from "./types.ts";

export type Controller = (req: ControlRequest) => Promise<void>;

/** A callback endpoint owned by another plugin process on this machine. */
export interface Forwarder {
  id: string;
  port: number;
  token: string;
}

export interface HubOptions {
  port: number;
  host: string;
  token?: string;
  /** optional read-only token; requires `token` */
  viewerToken?: string;
  /** expose Prometheus metrics at /metrics */
  metrics?: boolean;
  /** extra host names accepted without a token (e.g. a Tailscale MagicDNS name) */
  allowedHosts?: string[];
  html: string;
  js: string;
  onForward?: (owner: Forwarder, sessions: string[]) => void;
}

/** header the plugin sends when forwarding events; a custom header forces a CORS preflight in browsers */
export const INGEST_HEADER = "x-pixel-office";

const COOKIE = "po_token";
const MAX_BODY = 5 * 1024 * 1024;
const CONTROL_LIMIT = 30;
const CONTROL_WINDOW = 10_000;
const AUDIT_MAX = 200;
const SSE_FLUSH_MS = 50;
const SSE_LIMIT = 512 * 1024;

const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
};

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
  "font-src 'self' data:; img-src 'self' data:; connect-src 'self'";

const LOOPBACK_NAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** Host header without the port, lower-cased; keeps IPv6 brackets */
export function hostName(header: string | undefined): string {
  const h = (header ?? "").trim().toLowerCase();
  if (h.startsWith("[")) return h.slice(0, h.indexOf("]") + 1);
  return h.replace(/:\d+$/, "");
}

/**
 * Without a token every route is limited to hosts a DNS-rebinding page cannot pose as: loopback names,
 * IP literals (a rebinding page always sends its own domain) and names listed in allowedHosts.
 */
export function hostAllowed(header: string | undefined, opts: Pick<HubOptions, "token" | "allowedHosts">): boolean {
  if (opts.token) return true;
  const host = hostName(header);
  if (!host) return false;
  if (LOOPBACK_NAMES.has(host) || IPV4.test(host) || (host.startsWith("[") && host.endsWith("]"))) return true;
  return (opts.allowedHosts ?? []).some((h) => h.toLowerCase() === host);
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function readCookie(req: IncomingMessage, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
}

const isLoopback = (addr?: string) => !!addr && (addr === "::1" || addr.startsWith("127.") || addr === "::ffff:127.0.0.1");

function isControl(body: any): body is ControlRequest {
  if (!body || typeof body !== "object") return false;
  if (body.action === "question") {
    if (typeof body.sessionID !== "string" || !body.sessionID) return false;
    if (typeof body.requestID !== "string" || !body.requestID) return false;
    if (body.decision === "reject") return true;
    const answers = body.answers;
    return Array.isArray(answers) && answers.length > 0 && answers.length <= 16 &&
      answers.every((a: unknown) => Array.isArray(a) && a.length <= 16 &&
        a.every((v) => typeof v === "string" && v.length <= 500));
  }
  if (body.action === "session") {
    if (typeof body.sessionID !== "string" || !body.sessionID) return false;
    if (body.op === "delete") return true;
    return body.op === "rename" && typeof body.title === "string" && !!body.title.trim() && body.title.length <= 200;
  }
  if (body.action === "prompt") {
    // a prompt may target an existing session, or an agent whose session is created on the fly
    return typeof body.text === "string" && !!body.text.trim() && body.text.length <= 20_000 &&
      (typeof body.sessionID === "string" || typeof body.agent === "string");
  }
  return typeof body.sessionID === "string" && !!body.sessionID &&
    (body.action === "interrupt" || (body.action === "permission" && typeof body.requestID === "string" &&
      ["once", "always", "reject"].includes(body.decision)));
}

/** Coalesces replaceable ops so one SSE frame carries the latest state instead of every intermediate one. */
export function coalesceOps(ops: Op[]): Op[] {
  const out: Op[] = [];
  const index = new Map<string, number>();
  const removed = new Set<string>();
  let truncated = false;
  for (const op of ops) {
    if (op.op === "agent-remove" || op.op === "history-remove") {
      removed.add("s:" + op.id);
      out.push(op);
      continue;
    }
    if (op.op === "room-remove") {
      removed.add("r:" + op.id);
      out.push(op);
      continue;
    }
    if (op.op === "agent" || op.op === "room" || op.op === "history" || op.op === "team") {
      const key = op.op === "agent" ? "a:" + op.agent.id
        : op.op === "room" ? "r:" + op.room.id
          : op.op === "history" ? "h:" + op.record.agent.id
            : "team";
      const id = op.op === "agent" ? op.agent.id : op.op === "room" ? op.room.id : op.op === "history" ? op.record.agent.id : undefined;
      if (id && removed.has("s:" + id)) continue;
      const at = index.get(key);
      if (at !== undefined) out[at] = op;
      else {
        index.set(key, out.length);
        out.push(op);
      }
      continue;
    }
    if (op.op === "history-truncated") {
      if (!truncated) {
        truncated = true;
        out.push(op);
      }
      continue;
    }
    out.push(op);
  }
  return out;
}

interface SseClient {
  res: ServerResponse;
  stale: boolean;
}

function isForwarder(value: any): value is Forwarder {
  return !!value && typeof value.id === "string" && value.id.length <= 128 &&
    Number.isInteger(value.port) && value.port > 0 && value.port < 65536 &&
    typeof value.token === "string" && /^[a-f0-9]{64}$/.test(value.token);
}

/** Private reverse channel. No browser nonce or public UI is exposed here. */
export class ControlRelay {
  private server?: Server;
  private controller: Controller;
  private token = randomBytes(32).toString("hex");
  private id = randomBytes(16).toString("hex");

  constructor(controller: Controller) {
    this.controller = controller;
  }

  async listen(): Promise<Forwarder> {
    const server = createServer((req, res) => {
      const reply = (code: number, body = "") => {
        res.writeHead(code, { ...SECURITY_HEADERS, "content-type": "text/plain", "cache-control": "no-store" });
        res.end(body);
      };
      void (async () => {
        const bearer = req.headers.authorization?.replace(/^Bearer\s+/i, "") ?? "";
        if (!isLoopback(req.socket.remoteAddress) || !safeEqual(bearer, this.token)) return reply(401, "unauthorized");
        if (req.headers[INGEST_HEADER] !== "control") return reply(403, "missing control header");
        if (req.method !== "POST" || req.url !== "/") return reply(405);
        let body: unknown;
        try { body = JSON.parse(await readBody(req)); } catch { return reply(400, "bad request"); }
        if (!isControl(body)) return reply(400, "bad request");
        try {
          await this.controller(body);
          reply(200);
        } catch (err) {
          reply(502, String(err));
        }
      })().catch(() => { if (!res.headersSent) reply(500); else res.end(); });
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => { server.off("error", reject); resolve(); });
    });
    this.server = server;
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("relay has no port");
    return { id: this.id, token: this.token, port: address.port };
  }

  async close() {
    const server = this.server;
    this.server = undefined;
    if (server) {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
}

export class Hub {
  readonly store: Store;
  private opts: HubOptions;
  private clients = new Set<SseClient>();
  private pendingOps: Op[] = [];
  private flushTimer?: ReturnType<typeof setTimeout>;
  private server?: Server;
  private timers: ReturnType<typeof setInterval>[] = [];
  /** per-process secret embedded in the page; control requests must echo it (blocks cross-site POSTs) */
  private nonce = randomBytes(16).toString("hex");
  private controller?: Controller;
  private team: TeamAgent[] = [];
  private question = false;
  private styles: Record<string, AgentStyle> = {};
  private budget?: number;
  private locale = "en";
  private auditLog: AuditEntry[] = [];
  private controlHits = new Map<string, number[]>();
  private sseDropped = 0;
  private controlsOk = 0;
  private controlsError = 0;
  private rateLimited = 0;

  constructor(store: Store, opts: HubOptions) {
    this.store = store;
    this.opts = opts;
  }

  setController(c: Controller | undefined) {
    this.controller = c;
  }

  /** Configured agents, shown in the UI even before they have a session. */
  setTeam(team: TeamAgent[]) {
    const next = team.filter((a) => a && typeof a.name === "string" && a.name);
    if (JSON.stringify(next) === JSON.stringify(this.team)) return;
    this.team = next;
    // snapshots carry the list too, but an op updates connected clients without a reload
    this.broadcast([{ op: "team", team: next }]);
  }

  setQuestionControl(on: boolean) {
    this.question = !!on;
  }

  /** Configured per-agent seats/looks; shipped in snapshots so the web UI can seat them. */
  setStyles(styles: Record<string, AgentStyle>) {
    this.styles = styles ?? {};
  }

  setBudget(budget?: number) {
    this.budget = Number.isFinite(budget) && budget! > 0 ? budget : undefined;
  }

  setLocale(locale: string) {
    this.locale = locale === "es" ? "es" : "en";
  }

  private snapshot() {
    return { ...this.store.snapshot(), team: this.team, roles: this.styles, budget: this.budget, locale: this.locale };
  }

  /**
   * Writes from the UI (permission replies, stop) are allowed with a token, or without one only when
   * the server listens on loopback and the request names a loopback host (no DNS rebinding).
   */
  private controlAllowed(req: IncomingMessage): { ok: boolean; reason?: string } {
    if (!this.controller) return { ok: false, reason: "host API has no controls" };
    if (this.opts.token) return { ok: true };
    const loopbackBind = this.opts.host === "127.0.0.1" || this.opts.host === "localhost" || this.opts.host === "::1";
    if (!loopbackBind) return { ok: false, reason: "set PIXEL_OFFICE_TOKEN to control over the network" };
    if (!LOOPBACK_NAMES.has(hostName(req.headers.host))) return { ok: false, reason: "localhost only" };
    return { ok: true };
  }

  /** Simple sliding-window limit for control writes; the UI only needs a handful per interaction. */
  private allowControl(req: IncomingMessage): boolean {
    const key = req.socket.remoteAddress ?? "?";
    const now = Date.now();
    const recent = (this.controlHits.get(key) ?? []).filter((t) => now - t < CONTROL_WINDOW);
    if (recent.length >= CONTROL_LIMIT) {
      this.controlHits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.controlHits.set(key, recent);
    if (this.controlHits.size > 500) {
      for (const [ip, hits] of this.controlHits) {
        if (!hits.length || now - hits[hits.length - 1] > CONTROL_WINDOW) this.controlHits.delete(ip);
      }
    }
    return true;
  }

  private recordAudit(entry: AuditEntry) {
    this.auditLog.unshift(entry);
    if (this.auditLog.length > AUDIT_MAX) this.auditLog.length = AUDIT_MAX;
  }

  /** A short, non-sensitive description for the audit row (never the prompt text). */
  private auditDetail(body: ControlRequest): string | undefined {
    if (body.action === "prompt") return `${body.text.length} chars`;
    if (body.action === "question") return body.answers ? body.answers.flat().join(", ").slice(0, 80) : body.decision;
    if (body.action === "session") return body.op === "rename" ? `rename: ${body.title.slice(0, 60)}` : "delete";
    if (body.action === "permission") {
      const ask = body.sessionID ? this.store.agent(body.sessionID)?.ask : undefined;
      return ask?.title ?? body.requestID;
    }
    return undefined;
  }

  private controlAudit(body: ControlRequest, ok: boolean, error: string | undefined, ip: string | undefined): AuditEntry {
    return {
      at: Date.now(),
      action: body.action,
      sessionID: "sessionID" in body ? body.sessionID ?? "" : "",
      requestID: "requestID" in body ? body.requestID : undefined,
      decision: "decision" in body ? body.decision : undefined,
      detail: this.auditDetail(body),
      ok,
      error,
      ip,
    };
  }

  get clientCount() {
    return this.clients.size;
  }

  get port() {
    const address = this.server?.address();
    return address && typeof address !== "string" ? address.port : this.opts.port;
  }

  ingest(ev: BusEvent) {
    this.broadcast(this.store.apply(ev));
  }

  broadcast(ops: Op[]) {
    if (!ops.length || !this.clients.size) return;
    this.pendingOps.push(...ops);
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = undefined;
      this.flushOps();
    }, SSE_FLUSH_MS);
    this.flushTimer.unref?.();
  }

  private flushOps() {
    if (!this.pendingOps.length) return;
    const ops = coalesceOps(this.pendingOps.splice(0));
    if (!ops.length) return;
    const msg = `event: ops\ndata: ${JSON.stringify(ops)}\n\n`;
    for (const client of this.clients) {
      if (client.stale) continue;
      if (client.res.writableLength > SSE_LIMIT) {
        // the consumer is behind: drop this frame and send a full snapshot once it drains
        client.stale = true;
        this.sseDropped++;
        client.res.once("drain", () => {
          client.stale = false;
          this.sendSnapshot(client.res);
        });
        continue;
      }
      client.res.write(msg);
    }
  }

  private sendSnapshot(res: ServerResponse) {
    if (res.writableEnded || res.destroyed) return;
    res.write(`event: snapshot\ndata: ${JSON.stringify(this.snapshot())}\n\n`);
  }

  listen(): Promise<void> {
    return new Promise((resolve, reject) => {
      const server = createServer((req, res) => {
        this.handle(req, res).catch(() => {
          if (!res.headersSent) res.writeHead(500);
          res.end();
        });
      });
      server.once("error", reject);
      server.listen(this.opts.port, this.opts.host, () => {
        server.off("error", reject);
        server.on("error", () => {});
        this.server = server;
        this.timers.push(
          setInterval(() => this.broadcast(this.store.tick()), 250),
          setInterval(() => {
            for (const c of this.clients) if (!c.stale) c.res.write(": ping\n\n");
          }, 15_000),
        );
        for (const t of this.timers) (t as { unref?: () => void }).unref?.();
        resolve();
      });
    });
  }

  async close() {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    clearTimeout(this.flushTimer);
    this.flushTimer = undefined;
    this.pendingOps = [];
    for (const c of this.clients) c.res.end();
    this.clients.clear();
    const s = this.server;
    this.server = undefined;
    if (s) await new Promise<void>((r) => s.close(() => r()));
  }

  /** The role of the caller, or undefined when the token does not match. */
  private auth(req: IncomingMessage, url: URL): { role: "controller" | "viewer"; token?: string } | undefined {
    const token = this.opts.token;
    if (!token) return { role: "controller" };
    const bearer = req.headers.authorization?.replace(/^Bearer\s+/i, "");
    const given = url.searchParams.get("token") ?? bearer ?? readCookie(req, COOKIE);
    if (!given) return;
    if (safeEqual(given, token)) return { role: "controller", token: given };
    if (this.opts.viewerToken && safeEqual(given, this.opts.viewerToken)) return { role: "viewer", token: given };
    return;
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", "http://x");
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (!hostAllowed(req.headers.host, this.opts)) {
      return this.send(res, 421, "text/plain; charset=utf-8", "Host not allowed – set a token or add the name to allowedHosts.");
    }

    const auth = this.auth(req, url);

    if (path === "/api/control" && req.method === "POST") {
      if (!auth) return this.send(res, 401, "text/plain", "unauthorized");
      if (auth.role !== "controller") return this.send(res, 403, "text/plain", "read-only viewer");
      const nonce = req.headers["x-po-nonce"];
      if (typeof nonce !== "string" || !safeEqual(nonce, this.nonce)) return this.send(res, 403, "text/plain", "bad nonce");
      const allowed = this.controlAllowed(req);
      if (!allowed.ok) return this.send(res, 403, "text/plain", allowed.reason ?? "forbidden");
      const ip = isLoopback(req.socket.remoteAddress) ? "local" : req.socket.remoteAddress;
      if (!this.allowControl(req)) {
        this.rateLimited++;
        this.recordAudit({ at: Date.now(), action: "rate-limit", sessionID: "", ok: false, error: "too many control requests", ip });
        return this.send(res, 429, "application/json", JSON.stringify({ ok: false, error: "too many control requests" }), { "retry-after": "2" });
      }
      let body: unknown;
      try {
        body = JSON.parse((await readBody(req)) || "{}");
      } catch {
        return this.send(res, 400, "text/plain", "bad json");
      }
      if (!isControl(body)) {
        return this.send(res, 400, "text/plain", "bad request");
      }
      try {
        // describe the request before the controller clears the pending ask
        const entry = this.controlAudit(body, true, undefined, ip);
        await this.controller!(body);
        this.recordAudit(entry);
        this.controlsOk++;
        return this.send(res, 200, "application/json", JSON.stringify({ ok: true }));
      } catch (err) {
        const entry = this.controlAudit(body, false, String(err).slice(0, 200), ip);
        this.recordAudit(entry);
        this.controlsError++;
        return this.send(res, 502, "application/json", JSON.stringify({ ok: false, error: String(err) }));
      }
    }

    if (path === "/api/ingest" && req.method === "POST") {
      // without a token, only same-host opencode processes may push events
      const ok = this.opts.token ? auth?.role === "controller" : isLoopback(req.socket.remoteAddress);
      if (!ok) return this.send(res, 401, "text/plain", "unauthorized");
      // web pages cannot add custom headers cross-origin without a preflight, which is never answered
      if (req.headers[INGEST_HEADER] !== "ingest") return this.send(res, 403, "text/plain", "missing ingest header");
      const body = await readBody(req);
      let payload: any;
      try {
        payload = JSON.parse(body || "{}");
      } catch {
        return this.send(res, 400, "text/plain", "bad json");
      }
      const events: BusEvent[] = payload.events ?? [];
      if (!Array.isArray(events)) return this.send(res, 400, "text/plain", "bad events");
      if (payload.owner !== undefined) {
        // Callbacks are exclusively local; never accept an arbitrary remote URL.
        if (!isLoopback(req.socket.remoteAddress) || !isForwarder(payload.owner) ||
            !Array.isArray(payload.sessions) || !payload.sessions.every((id: unknown) => typeof id === "string")) {
          return this.send(res, 400, "text/plain", "bad owner");
        }
        this.opts.onForward?.(payload.owner, payload.sessions);
      }
      for (const ev of events) this.ingest(ev);
      return this.send(res, 204, "text/plain", "");
    }

    if (!auth) {
      return this.send(res, 401, "text/html; charset=utf-8", UNAUTHORIZED_PAGE);
    }

    // first visit with ?token=… → remember it in a cookie and drop it from the URL
    if (this.opts.token && url.searchParams.has("token") && req.method === "GET") {
      url.searchParams.delete("token");
      const q = url.searchParams.toString();
      res.writeHead(302, {
        ...SECURITY_HEADERS,
        "set-cookie": `${COOKIE}=${encodeURIComponent(auth.token ?? this.opts.token!)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`,
        location: (req.url ?? "/").split("?")[0] + (q ? "?" + q : ""),
      });
      return res.end();
    }

    if (req.method !== "GET") return this.send(res, 405, "text/plain", "method not allowed");

    switch (path) {
      case "/":
      case "/index.html":
        return this.send(res, 200, "text/html; charset=utf-8", this.opts.html.replace("</head>", `<meta name="po-nonce" content="${this.nonce}" /></head>`), {
          "content-security-policy": CSP,
        });
      case "/app.js":
        return this.send(res, 200, "text/javascript; charset=utf-8", this.opts.js);
      case "/api/caps": {
        const allowed = this.controlAllowed(req);
        const control = auth.role === "controller" && allowed.ok;
        const reason = auth.role === "viewer" ? "read-only viewer" : control ? undefined : allowed.reason;
        return this.send(res, 200, "application/json", JSON.stringify({
          control,
          question: control && this.question,
          viewer: auth.role === "viewer",
          reason,
          nonce: control ? this.nonce : undefined,
        }));
      }
      case "/api/state":
        return this.send(res, 200, "application/json", JSON.stringify(this.snapshot()));
      case "/api/audit":
        return this.send(res, 200, "application/json", JSON.stringify({ entries: this.auditLog }));
      case "/metrics": {
        if (!this.opts.metrics) return this.send(res, 404, "text/plain", "not found");
        const snapshot = this.store.snapshot();
        const agents = snapshot.agents;
        const waiting = agents.filter((a) => a.waiting).length;
        const errors = agents.filter((a) => a.status === "error" || a.failure).length;
        const lines = [
          "# HELP pixel_office_clients Connected SSE clients",
          "# TYPE pixel_office_clients gauge",
          `pixel_office_clients ${this.clients.size}`,
          "# HELP pixel_office_rooms Sessions tracked as rooms",
          "# TYPE pixel_office_rooms gauge",
          `pixel_office_rooms ${snapshot.rooms.length}`,
          "# HELP pixel_office_agents Agents tracked in rooms",
          "# TYPE pixel_office_agents gauge",
          `pixel_office_agents ${agents.length}`,
          "# HELP pixel_office_waiting Agents waiting for an approval or answer",
          "# TYPE pixel_office_waiting gauge",
          `pixel_office_waiting ${waiting}`,
          "# HELP pixel_office_errors Agents with an unresolved failure",
          "# TYPE pixel_office_errors gauge",
          `pixel_office_errors ${errors}`,
          "# HELP pixel_office_controls_total Control requests by result",
          "# TYPE pixel_office_controls_total counter",
          `pixel_office_controls_total{result="ok"} ${this.controlsOk}`,
          `pixel_office_controls_total{result="error"} ${this.controlsError}`,
          "# HELP pixel_office_rate_limited_total Control requests rejected by the rate limit",
          "# TYPE pixel_office_rate_limited_total counter",
          `pixel_office_rate_limited_total ${this.rateLimited}`,
          "# HELP pixel_office_sse_dropped_total SSE frames skipped because a client was behind",
          "# TYPE pixel_office_sse_dropped_total counter",
          `pixel_office_sse_dropped_total ${this.sseDropped}`,
        ];
        return this.send(res, 200, "text/plain; version=0.0.4; charset=utf-8", lines.join("\n") + "\n");
      }
      case "/api/transcript": {
        const id = url.searchParams.get("id") ?? "";
        const transcript = id ? this.store.transcript(id) : undefined;
        if (!transcript) return this.send(res, 404, "application/json", JSON.stringify({ ok: false, error: "unknown session" }));
        return this.send(res, 200, "application/json", JSON.stringify({ id, ...transcript }));
      }
      case "/api/events":
        return this.stream(req, res);
      case "/healthz":
        return this.send(res, 200, "text/plain", "ok");
    }
    return this.send(res, 404, "text/plain", "not found");
  }

  private stream(req: IncomingMessage, res: ServerResponse) {
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    });
    res.write(`retry: 3000\n\nevent: snapshot\ndata: ${JSON.stringify(this.snapshot())}\n\n`);
    const client: SseClient = { res, stale: false };
    this.clients.add(client);
    req.on("close", () => this.clients.delete(client));
  }

  private send(res: ServerResponse, status: number, type: string, body: string, extra: Record<string, string> = {}) {
    res.writeHead(status, { ...SECURITY_HEADERS, "content-type": type, "cache-control": "no-store", ...extra });
    res.end(body);
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const UNAUTHORIZED_PAGE = `<!doctype html><meta charset="utf-8"><title>Pixel Office</title>
<body style="background:#16121f;color:#e9e4ff;font:16px monospace;display:grid;place-items:center;height:100vh;margin:0">
<div>🔒 Token required. Open the URL with <code>?token=…</code> (PIXEL_OFFICE_TOKEN).</div></body>`;
