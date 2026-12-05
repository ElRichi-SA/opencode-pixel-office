import { test } from "node:test";
import assert from "node:assert/strict";
import { get, request } from "node:http";
import { coalesceOps, ControlRelay, Hub, hostAllowed, hostName, INGEST_HEADER } from "../src/server.ts";
import { Store } from "../src/store.ts";
import { control, http } from "./http.ts";
import type { ControlRequest, Op, Snapshot } from "../src/types.ts";
import { ClientState } from "../web/state.ts";

test("hostName strips ports and keeps IPv6 brackets", () => {
  assert.equal(hostName("LocalHost:4777"), "localhost");
  assert.equal(hostName("[::1]:4777"), "[::1]");
  assert.equal(hostName("192.168.1.5"), "192.168.1.5");
  assert.equal(hostName(undefined), "");
});

test("without a token only loopback, IP literals and allowedHosts pass", () => {
  const open = { allowedHosts: ["box.tail1.ts.net"] };
  for (const h of ["127.0.0.1:4777", "localhost:4777", "[::1]:4777", "192.168.178.25:4777", "[fd7a::1]:4777", "box.tail1.ts.net:4777"]) {
    assert.equal(hostAllowed(h, open), true, h);
  }
  for (const h of ["evil.example:4777", "127.0.0.1.evil.example", "", undefined]) assert.equal(hostAllowed(h, open), false, String(h));
  assert.equal(hostAllowed("evil.example", { token: "t" }), true, "a token protects every host");
});

function call(port: number, path: string, opts: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
  return new Promise<number>((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method: opts.method ?? "GET", headers: opts.headers }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on("error", reject);
    req.end(opts.body);
  });
}

test("server rejects rebinding hosts and header-less ingest", async () => {
  const hub = new Hub(new Store(), { port: 0, host: "127.0.0.1", html: "<html></html>", js: "" });
  await hub.listen();
  const port = (hub as unknown as { server: { address(): { port: number } } }).server.address().port;
  try {
    assert.equal(await call(port, "/api/state"), 200);
    assert.equal(await call(port, "/api/state", { headers: { host: "evil.example:1" } }), 421);
    assert.equal(await call(port, "/", { headers: { host: "evil.example:1" } }), 421);
    const body = JSON.stringify({ events: [] });
    assert.equal(await call(port, "/api/ingest", { method: "POST", headers: { "content-type": "text/plain" }, body }), 403);
    assert.equal(await call(port, "/api/ingest", { method: "POST", headers: { "content-type": "application/json", [INGEST_HEADER]: "ingest" }, body }), 204);
  } finally {
    await hub.close();
  }
});

test("team list rides along in snapshots and hardened endpoints reject malformed JSON", async (t) => {
  const hub = new Hub(new Store(), { port: 0, host: "127.0.0.1", html: "", js: "" });
  hub.setController(async () => {});
  t.after(() => hub.close());
  await hub.listen();
  hub.setTeam([{ name: "jefe-oficina", description: "Lead", mode: "primary" }, { name: "" } as any]);
  hub.setStyles({ "jefe-oficina": { zone: "boss", label: "Jefe" } });
  const state = JSON.parse((await http(hub.port, "/api/state")).body);
  assert.deepEqual(state.team, [{ name: "jefe-oficina", description: "Lead", mode: "primary" }]);
  assert.deepEqual(state.roles, { "jefe-oficina": { zone: "boss", label: "Jefe" } });

  const caps = JSON.parse((await http(hub.port, "/api/caps")).body);
  const headers = { "x-po-nonce": caps.nonce, "content-type": "application/json" };
  // raw, broken JSON must be a client error and must not reach the controller
  assert.equal(await call(hub.port, "/api/control", { method: "POST", headers, body: "{oops" }), 400);
  // a prompt can target an agent instead of a session
  const accepted = await http(hub.port, "/api/control", {
    method: "POST", headers, body: { action: "prompt", agent: "jefe-oficina", text: "Hola" },
  });
  assert.equal(accepted.status, 200);
  assert.equal(await call(hub.port, "/api/control", { method: "POST", headers, body: JSON.stringify({ action: "prompt", text: "   " }) }), 400);
  assert.equal(await call(hub.port, "/api/ingest", {
    method: "POST", headers: { [INGEST_HEADER]: "ingest", "content-type": "application/json" }, body: "{oops",
  }), 400);
});

test("relay requires its private bearer and non-browser header, and validates controls", async (t) => {
  let calls = 0;
  const relay = new ControlRelay(async () => { calls++; }); t.after(() => relay.close());
  const owner = await relay.listen();
  const body = { action: "interrupt", sessionID: "s" };
  const auth = { authorization: `Bearer ${owner.token}` };
  assert.equal((await http(owner.port, "/", { method: "POST", body })).status, 401);
  assert.equal((await http(owner.port, "/", { method: "POST", headers: { ...auth }, body })).status, 403);
  const headers = { ...auth, [INGEST_HEADER]: "control" };
  assert.equal((await http(owner.port, "/", { method: "POST", headers, body: { action: "delete", sessionID: "s" } })).status, 400);
  assert.equal((await http(owner.port, "/", { method: "POST", headers, body })).status, 200);
  assert.equal(calls, 1);
});

test("capability nonce stays behind token and host checks", async (t) => {
  const hub = new Hub(new Store(), { port: 0, host: "127.0.0.1", token: "secret", html: "", js: "" });
  hub.setController(async () => {}); t.after(() => hub.close()); await hub.listen();
  assert.equal((await http(hub.port, "/api/caps")).status, 401);
  const caps = await http(hub.port, "/api/caps", { headers: { authorization: "Bearer secret" } });
  assert.equal(caps.status, 200); assert.match(JSON.parse(caps.body).nonce, /^[a-f0-9]{32}$/);
  assert.equal(caps.headers["access-control-allow-origin"], undefined);
  assert.equal(caps.headers["cache-control"], "no-store");
});

test("ingest rejects invalid callback endpoints without applying events", async (t) => {
  const store = new Store();
  const hub = new Hub(store, { port: 0, host: "127.0.0.1", html: "", js: "" });
  t.after(() => hub.close()); await hub.listen();
  const res = await http(hub.port, "/api/ingest", {
    method: "POST", headers: { [INGEST_HEADER]: "ingest" },
    body: { events: [{ type: "session.created", properties: { info: { id: "s" } } }], owner: { id: "x", port: -1, token: "x" }, sessions: ["s"] },
  });
  assert.equal(res.status, 400); assert.equal(store.has("s"), false);
});

test("SSE reconnect restores archived history; live history ops and server restart replace it", async (t) => {
  let now = 1_000_000;
  const store = new Store(() => now);
  const hub = new Hub(store, { port: 0, host: "127.0.0.1", html: "", js: "" });
  t.after(() => hub.close()); await hub.listen();
  hub.ingest({ type: "session.created", properties: { info: { id: "root" } } });
  hub.ingest({ type: "session.created", properties: { info: { id: "child", parentID: "root" } } });
  hub.ingest({ type: "session.status", properties: { sessionID: "child", status: { type: "busy" } } });
  now += 1000;
  hub.ingest({ type: "session.error", properties: { sessionID: "child", error: { message: "failed" } } });
  hub.ingest({ type: "session.idle", properties: { sessionID: "child" } });
  now += 61_000; hub.broadcast(store.tick());
  const client = new ClientState();

  const stream = (port: number, onSnapshot?: () => void) => new Promise<Snapshot>((resolve, reject) => {
    let buffer = "", snapshot: Snapshot;
    const req = request({ host: "127.0.0.1", port, path: "/api/events" }, (res) => {
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        buffer += chunk;
        let boundary: number;
        while ((boundary = buffer.indexOf("\n\n")) >= 0) {
          const frame = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2);
          const data = frame.split("\n").find((line) => line.startsWith("data: "))?.slice(6);
          if (!data) continue;
          if (frame.startsWith("event: snapshot")) {
            snapshot = JSON.parse(data); client.load(snapshot);
            if (onSnapshot) onSnapshot();
            else { req.destroy(); resolve(snapshot); }
          } else if (frame.startsWith("event: ops")) {
            const ops: Op[] = JSON.parse(data); client.apply(ops);
            if (ops.some((op) => op.op === "history-remove" && op.id === "child")) {
              req.destroy(); resolve(snapshot);
            }
          }
        }
      });
    });
    req.setTimeout(5000, () => req.destroy(new Error("SSE test timed out")));
    req.on("error", reject); req.end();
  });

  const first = await stream(hub.port);
  const reloaded = JSON.parse((await http(hub.port, "/api/state")).body) as Snapshot;
  const reconnected = await stream(hub.port);
  assert.deepEqual(first.history, reloaded.history);
  assert.deepEqual(first.history, reconnected.history);
  assert.equal(client.history.get("child")?.archived, true);
  assert.equal(client.agents.has("child"), false);
  await stream(hub.port, () => {
    now += 1000;
    hub.ingest({ type: "session.status", properties: { sessionID: "root", status: { type: "busy" } } });
    hub.ingest({ type: "session.deleted", properties: { info: { id: "child" } } });
  });
  assert.equal(client.history.get("root")?.intervals.at(-1)?.state, "working");
  assert.equal(client.history.has("child"), false);
  await hub.close();
  const restarted = new Hub(new Store(), { port: 0, host: "127.0.0.1", html: "", js: "" });
  t.after(() => restarted.close()); await restarted.listen();
  await stream(restarted.port);
  assert.equal(client.history.size, 0);
});

test("transcript endpoint returns the full text and hides unknown sessions", async (t) => {
  const store = new Store();
  const hub = new Hub(store, { port: 0, host: "127.0.0.1", html: "", js: "" });
  hub.setController(async () => {});
  t.after(() => hub.close());
  await hub.listen();
  hub.ingest({ type: "session.created", properties: { info: { id: "s" } } });
  hub.ingest({ type: "message.updated", properties: { info: { id: "m", sessionID: "s", role: "assistant" } } });
  const text = "Respuesta completa ".repeat(40);
  hub.ingest({ type: "message.part.updated", properties: { part: { id: "p", sessionID: "s", messageID: "m", type: "text", text, time: { start: 1, end: 2 } } } });
  const res = await http(hub.port, "/api/transcript?id=s");
  assert.equal(res.status, 200);
  const body = JSON.parse(res.body);
  assert.equal(body.id, "s");
  assert.equal(body.entries[0].text, text);
  assert.ok(body.rev >= 1);
  assert.equal((await http(hub.port, "/api/transcript?id=nope")).status, 404);
  assert.equal((await http(hub.port, "/api/transcript")).status, 404);
});

test("question answers are validated controls and advertise their capability", async (t) => {
  const calls: ControlRequest[] = [];
  const hub = new Hub(new Store(), { port: 0, host: "127.0.0.1", html: "", js: "" });
  hub.setController(async (req) => { calls.push(req); });
  hub.setQuestionControl(true);
  t.after(() => hub.close());
  await hub.listen();
  const caps = JSON.parse((await http(hub.port, "/api/caps")).body);
  assert.equal(caps.control, true);
  assert.equal(caps.question, true);

  const answer: ControlRequest = { action: "question", sessionID: "s", requestID: "q1", answers: [["Postgres"]] };
  const reject: ControlRequest = { action: "question", sessionID: "s", requestID: "q1", decision: "reject" };
  assert.equal((await control(hub.port, answer)).status, 200);
  assert.equal((await control(hub.port, reject)).status, 200);
  assert.deepEqual(calls, [answer, reject] as ControlRequest[]);

  const empty = { action: "question", sessionID: "s", requestID: "q1", answers: [] } as any;
  assert.equal((await control(hub.port, empty)).status, 400);
  const bad = { action: "question", sessionID: "s", requestID: "q1", answers: [[1]] } as any;
  assert.equal((await control(hub.port, bad)).status, 400);
  const noId = { action: "question", sessionID: "s", answers: [["x"]] } as any;
  assert.equal((await control(hub.port, noId)).status, 400);
});

test("control requests are audited and rate limited per client", async (t) => {
  const hub = new Hub(new Store(), { port: 0, host: "127.0.0.1", html: "", js: "" });
  hub.setController(async (req) => {
    if (req.sessionID === "bad") throw new Error("host rejected");
  });
  t.after(() => hub.close());
  await hub.listen();

  assert.equal((await control(hub.port, { action: "interrupt", sessionID: "s" })).status, 200);
  let entries = JSON.parse((await http(hub.port, "/api/audit")).body).entries;
  assert.equal(entries[0].action, "interrupt");
  assert.equal(entries[0].ok, true);
  assert.equal(entries[0].ip, "local");
  assert.equal(entries[0].sessionID, "s");

  assert.equal((await control(hub.port, { action: "interrupt", sessionID: "bad" })).status, 502);
  entries = JSON.parse((await http(hub.port, "/api/audit")).body).entries;
  assert.equal(entries[0].ok, false);
  assert.match(entries[0].error, /host rejected/);

  for (let i = 0; i < 28; i++) assert.equal((await control(hub.port, { action: "interrupt", sessionID: "s" })).status, 200);
  const limited = await control(hub.port, { action: "interrupt", sessionID: "s" });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers["retry-after"], "2");
  entries = JSON.parse((await http(hub.port, "/api/audit")).body).entries;
  assert.equal(entries[0].action, "rate-limit");
  assert.equal(entries[0].ok, false);
});

test("a viewer token can read the office but never control it", async (t) => {
  const store = new Store();
  store.apply({ type: "session.created", properties: { info: { id: "s" } } });
  const hub = new Hub(store, { port: 0, host: "127.0.0.1", token: "ctl", viewerToken: "view", html: "", js: "" });
  hub.setController(async () => {});
  t.after(() => hub.close());
  await hub.listen();

  const viewer = { authorization: "Bearer view" };
  const controller = { authorization: "Bearer ctl" };
  const vcaps = JSON.parse((await http(hub.port, "/api/caps", { headers: viewer })).body);
  assert.equal(vcaps.control, false);
  assert.equal(vcaps.viewer, true);
  assert.equal(vcaps.nonce, undefined);
  assert.equal((await http(hub.port, "/api/state", { headers: viewer })).status, 200);
  assert.equal((await http(hub.port, "/api/audit", { headers: viewer })).status, 200);
  assert.equal((await http(hub.port, "/api/transcript?id=s", { headers: viewer })).status, 200);
  const denied = await http(hub.port, "/api/control", {
    method: "POST",
    headers: { ...viewer, "x-po-nonce": "whatever", "content-type": "application/json" },
    body: { action: "interrupt", sessionID: "s" },
  });
  assert.equal(denied.status, 403);
  assert.match(denied.body, /read-only/);
  const ingest = await http(hub.port, "/api/ingest", {
    method: "POST",
    headers: { ...viewer, [INGEST_HEADER]: "ingest", "content-type": "application/json" },
    body: { events: [] },
  });
  assert.equal(ingest.status, 401);

  const ccaps = JSON.parse((await http(hub.port, "/api/caps", { headers: controller })).body);
  assert.equal(ccaps.control, true);
  assert.equal(ccaps.viewer, false);
  assert.match(ccaps.nonce, /^[a-f0-9]{32}$/);

  const redirect = await http(hub.port, "/?token=view");
  assert.equal(redirect.status, 302);
  const cookie = redirect.headers["set-cookie"]?.[0] ?? "";
  assert.match(cookie, /po_token=view/);
  assert.doesNotMatch(cookie, /ctl/);
});

const testAgent = (id: string, tokens = 0): Op => ({
  op: "agent",
  agent: {
    id, roomId: "r", name: id, title: id, status: "idle", waiting: false,
    files: [], edits: 0, todos: [], tokens, cost: 0, createdAt: 0, updatedAt: 0, lastActivityAt: 0,
  },
});

test("coalesceOps keeps the last replaceable op and every feed entry", () => {
  const out = coalesceOps([
    testAgent("a", 1),
    { op: "feed", id: "a", entry: { ts: 1, kind: "text", text: "first" } },
    testAgent("a", 7),
    testAgent("b"),
    { op: "room", room: { id: "r", title: "one", directory: "/x", createdAt: 0, updatedAt: 0 } },
    { op: "room", room: { id: "r", title: "two", directory: "/x", createdAt: 0, updatedAt: 0 } },
    { op: "team", team: [{ name: "a" }] },
    { op: "team", team: [{ name: "b" }] },
    { op: "history-truncated" },
    { op: "history-truncated" },
    { op: "agent-remove", id: "gone" },
    testAgent("gone"),
  ]);
  assert.equal(out.filter((o) => o.op === "agent").length, 2);
  const agentA = out.find((o): o is Extract<Op, { op: "agent" }> => o.op === "agent" && o.agent.id === "a");
  assert.equal(agentA?.agent.tokens, 7);
  assert.equal(out.filter((o) => o.op === "feed").length, 1);
  assert.equal(out.filter((o) => o.op === "room").length, 1);
  assert.equal((out.find((o) => o.op === "room") as any).room.title, "two");
  assert.equal(out.filter((o) => o.op === "team").length, 1);
  assert.equal((out.find((o) => o.op === "team") as any).team[0].name, "b");
  assert.equal(out.filter((o) => o.op === "history-truncated").length, 1);
  assert.equal(out.some((o) => o.op === "agent" && o.agent.id === "gone"), false);
});

test("SSE clients receive one coalesced frame per flush window", async (t) => {
  const hub = new Hub(new Store(), { port: 0, host: "127.0.0.1", html: "", js: "" });
  t.after(() => hub.close());
  await hub.listen();
  const chunks: string[] = [];
  const req = get({ host: "127.0.0.1", port: hub.port, path: "/api/events" }, (res) => {
    res.setEncoding("utf8");
    res.on("data", (chunk) => chunks.push(chunk));
  });
  t.after(() => req.destroy());
  await new Promise((resolve) => setTimeout(resolve, 60));

  hub.broadcast([testAgent("a", 1), { op: "feed", id: "a", entry: { ts: 1, kind: "text", text: "hello" } }]);
  hub.broadcast([testAgent("a", 9), testAgent("b")]);
  await new Promise((resolve) => setTimeout(resolve, 180));

  const frames = chunks.join("").split("event: ops\ndata: ").slice(1);
  assert.equal(frames.length, 1, "both broadcasts share one frame");
  const ops = JSON.parse(frames[0].split("\n\n")[0]);
  assert.equal(ops.filter((o: any) => o.op === "agent").length, 2);
  assert.equal(ops.find((o: any) => o.agent?.id === "a").agent.tokens, 9);
  assert.equal(ops.find((o: any) => o.op === "feed").entry.text, "hello");
});

test("metrics are opt-in and report gauges and control counters", async (t) => {
  const store = new Store();
  store.apply({ type: "session.created", properties: { info: { id: "s" } } });
  store.apply({ type: "permission.asked", properties: { sessionID: "s", id: "p", permission: "bash" } });
  const hub = new Hub(store, { port: 0, host: "127.0.0.1", html: "", js: "", metrics: true });
  hub.setController(async () => {});
  t.after(() => hub.close());
  await hub.listen();

  const res = await http(hub.port, "/metrics");
  assert.equal(res.status, 200);
  assert.match(res.headers["content-type"] ?? "", /text\/plain/);
  assert.match(res.body, /pixel_office_agents 1/);
  assert.match(res.body, /pixel_office_waiting 1/);
  assert.match(res.body, /pixel_office_controls_total\{result="ok"\} 0/);

  assert.equal((await control(hub.port, { action: "interrupt", sessionID: "s" })).status, 200);
  const after = await http(hub.port, "/metrics");
  assert.match(after.body, /pixel_office_controls_total\{result="ok"\} 1/);

  const off = new Hub(new Store(), { port: 0, host: "127.0.0.1", html: "", js: "" });
  t.after(() => off.close());
  await off.listen();
  assert.equal((await http(off.port, "/metrics")).status, 404);
});
