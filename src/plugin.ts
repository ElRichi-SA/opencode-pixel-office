// opencode plugin entry. One web server per process (singleton); further opencode
// processes on the same host forward their events to it via POST /api/ingest.

import type { Plugin } from "@opencode-ai/plugin";
import { HTML, JS } from "./assets.generated.ts";
import { loadConfig } from "./config.ts";
import { Instance, type Log, type Sink } from "./instance.ts";
import type { BusEvent } from "./store.ts";
import type { ControlRequest, TeamAgent } from "./types.ts";
import { sample, setSampling, toolEvent, V2Mapper } from "./v2.ts";

const KEY = Symbol.for("opencode-pixel-office");
const SEED_WINDOW = 2 * 60 * 60 * 1000;

declare const __BUILD__: string;
const BUILD = typeof __BUILD__ === "string" ? __BUILD__ : "dev";

interface Slot {
  build: string;
  instance: Promise<Instance>;
}
const g = globalThis as unknown as Record<symbol, Slot | undefined>;

async function acquire(options: Record<string, unknown>, log: Log): Promise<Instance | undefined> {
  const prev = g[KEY];
  if (prev && prev.build !== BUILD) {
    // hot reload of a new plugin version: the old module may never get disposed, so retire its server
    // (0.1.0 stored the bare instance promise in the slot)
    g[KEY] = undefined;
    const old: Promise<Instance> | undefined = typeof (prev as any).then === "function" ? (prev as any) : prev.instance;
    await old?.then((i) => i.close()).catch(() => {});
  }
  g[KEY] ??= {
    build: BUILD,
    instance: (async () => {
      const cfg = loadConfig(options);
      setSampling(cfg.debug);
      const inst = new Instance(cfg, log, { html: HTML, js: JS });
      await inst.start();
      return inst;
    })(),
  };
  try {
    const inst = await g[KEY]!.instance;
    inst.refs++;
    return inst;
  } catch (err) {
    g[KEY] = undefined;
    log("error", `Pixel Office could not start: ${String(err)}`);
  }
}

async function release(inst: Instance) {
  if (--inst.refs > 0) return;
  if (g[KEY]) {
    const current = await g[KEY]!.instance.catch(() => undefined);
    if (current === inst) g[KEY] = undefined;
  }
  await inst.close();
}

/** opencode 1.x host */
const server: Plugin = async (input, options) => {
  const { client } = input;
  const log: Log = (level, message) => {
    client.app.log({ body: { service: "pixel-office", level, message } }).catch(() => console.error(message));
  };
  const inst = await acquire(options ?? {}, log);
  if (!inst) return {};
  const c = client as any;
  inst.setQuestionControl(typeof c.question?.reply === "function");
  let notify: Sink | undefined;
  const source = inst.addController(async (req) => {
    if (req.action === "interrupt") {
      checkControlResult(await c.session.abort({ path: { id: req.sessionID }, throwOnError: true }));
    } else if (req.action === "session") {
      if (req.op === "delete") {
        checkControlResult(await c.session.delete({ path: { id: req.sessionID }, throwOnError: true }));
      } else {
        checkControlResult(await c.session.update({ path: { id: req.sessionID }, body: { title: req.title }, throwOnError: true }));
      }
    } else if (req.action === "question") {
      if (typeof c.question?.reply !== "function") throw new Error("question.reply is not available in this opencode version; answer in the terminal");
      try {
        if (req.decision === "reject") {
          if (typeof c.question.reject === "function") checkControlResult(await c.question.reject({ sessionID: req.sessionID, requestID: req.requestID }));
        } else {
          checkControlResult(await c.question.reply({ sessionID: req.sessionID, requestID: req.requestID, answers: req.answers ?? [] }));
        }
      } catch (err) {
        if (/not ?found/i.test(String(err))) notify?.({ type: "question.replied", properties: { sessionID: req.sessionID } });
        throw err;
      }
    } else if (req.action === "prompt") {
      let id = req.sessionID;
      if (!id) {
        const created = await c.session.create({ body: { title: req.text.slice(0, 80) }, throwOnError: true });
        id = created?.data?.id ?? created?.id;
        if (!id) throw new Error("could not create a session");
      }
      // resolves only after the whole run, so let it continue in the background
      void Promise.resolve(
        c.session.prompt({
          path: { id },
          body: { ...(req.agent ? { agent: req.agent } : {}), parts: [{ type: "text", text: req.text }] },
          throwOnError: true,
        }),
      ).catch((err: unknown) => log("warn", `prompt failed: ${String(err)}`));
    } else if (typeof c.permission?.reply === "function") {
      try {
        checkControlResult(await c.permission.reply({ sessionID: req.sessionID, requestID: req.requestID, reply: req.decision }, { throwOnError: true }));
      } catch (err) {
        if (/not ?found/i.test(String(err))) notify?.({ type: "permission.replied", properties: { sessionID: req.sessionID } });
        throw err;
      }
    } else {
      checkControlResult(await c.postSessionIdPermissionsPermissionId({ path: { id: req.sessionID, permissionID: req.requestID }, body: { response: req.decision }, throwOnError: true }));
    }
  });
  notify = source.ingest;
  void inst.seed(client, source.seed);
  void loadTeamV1(client, inst);
  return {
    event: async ({ event }) => {
      source.ingest(event as BusEvent);
    },
    dispose: async () => {
      source.dispose();
      await release(inst);
    },
  };
};

/** opencode 2.x host: setup(ctx) → dispose */
const setup = async (ctx: any): Promise<() => Promise<void>> => {
  // the TUI process also loads plugins but has no event stream — only the server hosts the office
  if (typeof ctx?.event?.subscribe !== "function") return async () => {};
  const log: Log = (level, message) => (level === "info" ? console.log : console.error)(`[pixel-office] ${message}`);
  const inst = await acquire(isRec(ctx.options) ? ctx.options : {}, log);
  if (!inst) return async () => {};
  inst.setQuestionControl(typeof ctx.question?.reply === "function");

  const mapper = new V2Mapper();
  const disposers: (() => unknown)[] = [];
  let notify: Sink | undefined;
  const source = inst.addController(async (req) => {
    if (req.action === "interrupt") {
      if (typeof ctx.session?.interrupt !== "function") throw new Error("session.interrupt is not available");
      checkControlResult(await ctx.session.interrupt({ sessionID: req.sessionID, resume: false }));
    } else if (req.action === "session") {
      if (req.op === "delete") {
        if (typeof ctx.session?.remove !== "function") throw new Error("session.remove is not available");
        checkControlResult(await ctx.session.remove({ sessionID: req.sessionID }));
      } else {
        if (typeof ctx.session?.update !== "function") throw new Error("session.update is not available");
        checkControlResult(await ctx.session.update({ sessionID: req.sessionID, title: req.title }));
      }
    } else if (req.action === "question") {
      if (typeof ctx.question?.reply !== "function") throw new Error("question.reply is not available in this opencode version; answer in the terminal");
      try {
        if (req.decision === "reject") {
          if (typeof ctx.question.reject === "function") checkControlResult(await ctx.question.reject({ sessionID: req.sessionID, requestID: req.requestID }));
        } else {
          checkControlResult(await ctx.question.reply({ sessionID: req.sessionID, requestID: req.requestID, answers: req.answers ?? [] }));
        }
      } catch (err) {
        if (/not ?found/i.test(String(err))) notify?.({ type: "question.replied", properties: { sessionID: req.sessionID } });
        throw err;
      }
    } else if (req.action === "prompt") {
      if (typeof ctx.session?.prompt !== "function") throw new Error("session.prompt is not available");
      let sid = req.sessionID;
      if (!sid) {
        if (typeof ctx.session.create !== "function") throw new Error("session.create is not available");
        sid = await createSession(ctx, req);
      }
      // prompt() resolves after the whole run, so never hold the control request open for it
      void Promise.resolve(ctx.session.prompt({ sessionID: sid, text: req.text }))
        .catch((err: unknown) => log("warn", `prompt failed: ${String(err)}`));
    } else {
      if (typeof ctx.permission?.reply !== "function") throw new Error("permission.reply is not available");
      try {
        checkControlResult(await ctx.permission.reply({ sessionID: req.sessionID, requestID: req.requestID, decision: req.decision }));
      } catch (err) {
        if (/not ?found/i.test(String(err))) notify?.({ type: "permission.replied", properties: { sessionID: req.sessionID } });
        throw err;
      }
    }
  });
  notify = source.ingest;
  disposers.push(source.dispose);

  for (const phase of ["before", "after"] as const) {
    try {
      const reg = await ctx.tool?.hook?.(`execute.${phase}`, async (e: unknown) => {
        sample(`tool.execute.${phase}`, e);
        const ev = toolEvent(e as Record<string, unknown>, phase);
        if (ev) source.ingest(ev);
      });
      if (reg?.dispose) disposers.push(() => reg.dispose());
    } catch (err) {
      log("warn", `tool.hook(${phase}) not available: ${String(err)}`);
    }
  }

  // events can reference sessions we never saw created (e.g. a revived subagent):
  // look them up once so the store learns the parent link and agent
  const known = new Set<string>();
  const lookup = (sid: string | undefined) => {
    if (!sid || known.has(sid) || typeof ctx.session?.get !== "function") return;
    known.add(sid);
    if (known.size > 5000) known.delete(known.values().next().value!);
    Promise.resolve(ctx.session.get({ sessionID: sid }))
      .then((res: any) => {
        const s = res?.data ?? res;
        if (s?.id) source.ingest({ type: "session.updated", properties: { info: { ...s, directory: s.directory ?? s.location?.directory } } });
      })
      .catch(() => {});
  };

  let stopped = false;
  const iterator = ctx.event.subscribe()[Symbol.asyncIterator]();
  disposers.push(() => {
    stopped = true;
    return iterator.return?.();
  });
  void (async () => {
    try {
      while (!stopped) {
        const next = await iterator.next();
        if (next.done) break;
        const ev = next.value;
        sample(String(ev?.type), ev);
        for (const mapped of mapper.map(ev ?? {})) {
          const p = mapped.properties ?? {};
          if (mapped.type === "session.created" || mapped.type === "session.updated") known.add(p.info?.id);
          else lookup(p.sessionID ?? p.part?.sessionID ?? p.info?.sessionID);
          source.ingest(mapped);
        }
      }
    } catch (err) {
      log("warn", `event stream ended: ${String(err)}`);
    }
  })();

  void seedV2(ctx, source.seed, source.ingest);
  void loadTeamV2(ctx, inst);

  return async () => {
    for (const d of disposers.splice(0)) {
      try {
        await d();
      } catch {
        // ignore
      }
    }
    await release(inst);
  };
};

async function recoverPermissions(ctx: any, sessions: any[], claim: Sink) {
  if (typeof ctx.permission?.list !== "function") return;
  await Promise.all(sessions.slice(-30).map(async (session) => {
    try {
      const res = await ctx.permission.list({ sessionID: session.id });
      const list: any[] = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
      for (const req of list) {
        if (!req?.id) continue;
        claim({
          type: "permission.asked",
          properties: {
            sessionID: req.sessionID ?? session.id,
            id: req.id,
            permission: req.action ?? req.permission,
            patterns: req.resources ?? req.patterns,
          },
        });
      }
    } catch {
      // older hosts may not expose the list
    }
  }));
}

/** Compacts the host's agent list into what the office renders (name + description + mode). */
function teamFrom(list: any[]): TeamAgent[] {
  const seen = new Set<string>();
  const team: TeamAgent[] = [];
  for (const a of list) {
    const name = typeof a?.id === "string" && a.id ? a.id : typeof a?.name === "string" ? a.name : undefined;
    if (!name || a?.hidden || (a?.mode && a.mode !== "primary" && a.mode !== "subagent") || seen.has(name)) continue;
    seen.add(name);
    team.push({ name, description: typeof a.description === "string" ? a.description : undefined, mode: typeof a.mode === "string" ? a.mode : undefined });
  }
  return team;
}

async function loadTeamV2(ctx: any, inst: Instance) {
  const read = async () => {
    try {
      if (typeof ctx.agent?.list !== "function") return;
      const res = await ctx.agent.list({});
      const list: any[] = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
      inst.setTeam(teamFrom(list));
    } catch {
      // the team list is cosmetic; a host without it still works
    }
  };
  await read();
  // agent files are discovered asynchronously: the first list only has built-ins
  for (const delay of [1000, 3000]) {
    const timer = setTimeout(() => void read(), delay);
    (timer as { unref?: () => void }).unref?.();
  }
}

async function loadTeamV1(client: any, inst: Instance) {
  try {
    if (typeof client.app?.agents !== "function") return;
    const res = await client.app.agents();
    const list: any[] = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
    inst.setTeam(teamFrom(list));
  } catch {
    // cosmetic
  }
}

/** Creates the session for an order addressed to an agent. */
async function createSession(ctx: any, req: Extract<ControlRequest, { action: "prompt" }>): Promise<string> {
  const created = await ctx.session.create({ ...(req.agent ? { agent: req.agent } : {}), title: req.text.trim().slice(0, 80) || "New session" });
  const sid = (created?.data ?? created)?.id;
  if (!sid) throw new Error("could not create a session");
  return sid;
}

async function seedV2(ctx: any, ingest: Sink, claim: Sink) {
  try {
    if (typeof ctx.session?.list !== "function") return;
    const res = await ctx.session.list({});
    const list: any[] = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
    sample("session.list[0]", list[0]);
    const now = Date.now();
    const recent: any[] = [];
    for (const s of list.sort((a, b) => (a.time?.created ?? 0) - (b.time?.created ?? 0))) {
      const updated = s.time?.updated ?? s.time?.created ?? 0;
      const idle = s.time?.idle;
      // v2 has no status listing: activity after the last idle mark means a run is in progress
      const running = now - updated < 10 * 60_000 && (idle == null || updated - idle > 5000);
      // roots from the last 2h; children only while they still seem to run
      if (s.parentID ? !running : now - updated > SEED_WINDOW) continue;
      recent.push(s);
      ingest({ type: "session.updated", properties: { info: { ...s, directory: s.directory ?? s.location?.directory } } });
      if (running) ingest({ type: "session.status", properties: { sessionID: s.id, status: { type: "busy" } } });
      // session.list carries the cumulative usage; seed it so a reload does not reset the Usage panel to zero
      const used = isRec(s.tokens) ? Number(s.tokens.input ?? 0) + Number(s.tokens.output ?? 0) + Number(s.tokens.reasoning ?? 0) : 0;
      if (used > 0) {
        ingest({
          type: "message.updated",
          properties: {
            info: {
              id: `v2-usage:${s.id}`,
              sessionID: s.id,
              role: "assistant",
              modelID: s.model?.id ?? s.modelID,
              cost: Number(s.cost ?? 0),
              tokens: { input: Number(s.tokens.input ?? 0), output: Number(s.tokens.output ?? 0), reasoning: Number(s.tokens.reasoning ?? 0) },
            },
          },
        });
      }
    }
    // pending permissions are not part of the session list; recover them so a reload never hides an ask
    await recoverPermissions(ctx, recent, claim);
  } catch {
    // seeding is best effort
  }
}

const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function checkControlResult(result: unknown) {
  // Some host APIs return error envelopes even when throwOnError is requested.
  if (!isRec(result)) return;
  const responseFailed = isRec(result.response) && result.response.ok === false;
  if (result.error != null || responseFailed) {
    throw new Error(typeof result.error === "string" ? result.error : JSON.stringify(result.error ?? "control failed"));
  }
}

export default { id: "opencode-pixel-office", server, setup };
