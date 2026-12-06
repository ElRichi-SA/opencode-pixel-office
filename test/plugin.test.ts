import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createOpencodeClient } from "@opencode-ai/sdk";
import plugin from "../src/plugin.ts";
import { Hub } from "../src/server.ts";
import { Store } from "../src/store.ts";
import { control, http } from "./http.ts";
import type { ControlRequest } from "../src/types.ts";

async function config(t: TestContext) {
  const probe = new Hub(new Store(), { port: 0, host: "127.0.0.1", html: "", js: "" });
  await probe.listen(); const port = probe.port; await probe.close();
  const names = ["PIXEL_OFFICE_PORT", "PIXEL_OFFICE_HOST", "PIXEL_OFFICE_TOKEN", "PIXEL_OFFICE_DEBUG"];
  const before = names.map((key) => process.env[key]);
  for (const key of names) delete process.env[key];
  t.after(() => names.forEach((key, i) => { if (before[i] === undefined) delete process.env[key]; else process.env[key] = before[i]; }));
  return { port, host: "127.0.0.1", token: "regression-token", debug: false, persistHistory: false };
}

test("v1 SDK HTTP errors reach the UI for both interrupt and permission replies", async (t) => {
  const options = await config(t);
  let failed = true;
  const requests: string[] = [];
  const client = createOpencodeClient({ baseUrl: "http://sdk.test", fetch: async (req: Request) => {
    requests.push(req.url);
    const isControl = /\/abort$|\/permissions\//.test(req.url);
    const status = isControl && failed ? 404 : 200;
    const data = status === 404 ? { name: "NotFoundError", data: { message: "session missing" } }
      : req.url.endsWith("/session") ? [] : {};
    return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
  } });
  const hooks = await plugin.server({ client } as never, options);
  t.after(() => hooks.dispose?.());
  await hooks.event!({ event: { type: "session.created", properties: { info: { id: "s" } } } as never });
  const interrupt = { action: "interrupt", sessionID: "s" } as const;
  const permission = { action: "permission", sessionID: "s", requestID: "req", decision: "reject" } as const;
  assert.equal((await control(options.port, interrupt, options.token)).status, 502);
  assert.equal((await control(options.port, permission, options.token)).status, 502);
  assert.ok(requests.some((url) => url.endsWith("/session/s/abort")));
  assert.ok(requests.some((url) => url.includes("/permissions/req")));
  failed = false;
  assert.equal((await control(options.port, interrupt, options.token)).status, 200);
  assert.equal((await control(options.port, permission, options.token)).status, 200);
});

test("v1 error envelopes cannot report success even if the API ignores throwOnError", async (t) => {
  const options = await config(t);
  const client = {
    app: { log: async () => {} },
    session: { list: async () => [], status: async () => ({}), abort: async () => ({ error: "cannot abort" }) },
    permission: { reply: async () => ({ error: "cannot approve" }) },
  };
  const hooks = await plugin.server({ client } as never, options);
  t.after(() => hooks.dispose?.());
  await hooks.event!({ event: { type: "session.created", properties: { info: { id: "s" } } } as never });
  const response = await control(options.port, { action: "interrupt", sessionID: "s" }, options.token);
  assert.equal(response.status, 502); assert.match(response.body, /cannot abort/);
  const approval = await control(options.port, { action: "permission", sessionID: "s", requestID: "req", decision: "once" }, options.token);
  assert.equal(approval.status, 502); assert.match(approval.body, /cannot approve/);
});

test("v2 seeded sessions retain their own controller and surface returned errors", async (t) => {
  const options = await config(t);
  function context(id: string) {
    return {
      options,
      event: { subscribe: () => ({ async *[Symbol.asyncIterator]() {} }) },
      session: {
        list: async () => [{ id, time: { created: Date.now() } }],
        interrupt: async () => ({ error: `interrupt ${id}` }),
      },
      permission: { reply: async () => ({ error: `permission ${id}` }) },
    };
  }
  const disposeA = await plugin.setup(context("a")); t.after(disposeA);
  const disposeB = await plugin.setup(context("b")); t.after(disposeB);
  const response = await control(options.port, { action: "interrupt", sessionID: "a" }, options.token);
  assert.equal(response.status, 502); assert.match(response.body, /interrupt a/);
  const reply = await control(options.port, { action: "permission", sessionID: "b", requestID: "req", decision: "once" }, options.token);
  assert.equal(reply.status, 502); assert.match(reply.body, /permission b/);
});

test("v2 questions use ctx.question.reply when the host exposes it", async (t) => {
  const options = await config(t);
  const calls: unknown[] = [];
  const ctx = {
    options,
    event: {
      subscribe: () => ({
        async *[Symbol.asyncIterator]() {
          yield { type: "session.created", data: { sessionID: "s" } };
        },
      }),
    },
    session: { list: async () => [] },
    question: {
      reply: async (args: unknown) => { calls.push(["reply", args]); },
      reject: async (args: unknown) => { calls.push(["reject", args]); },
    },
  };
  const dispose = await plugin.setup(ctx);
  t.after(dispose);

  const caps = JSON.parse((await http(options.port, "/api/caps", { headers: { authorization: `Bearer ${options.token}` } })).body);
  assert.equal(caps.question, true);
  const answer: ControlRequest = { action: "question", sessionID: "s", requestID: "q1", answers: [["Postgres"]] };
  assert.equal((await control(options.port, answer, options.token)).status, 200);
  const reject: ControlRequest = { action: "question", sessionID: "s", requestID: "q1", decision: "reject" };
  assert.equal((await control(options.port, reject, options.token)).status, 200);
  assert.deepEqual(calls, [
    ["reply", { sessionID: "s", requestID: "q1", answers: [["Postgres"]] }],
    ["reject", { sessionID: "s", requestID: "q1" }],
  ]);
});

test("a host without question.reply reports the capability as unavailable", async (t) => {
  const options = await config(t);
  const ctx = {
    options,
    event: { subscribe: () => ({ async *[Symbol.asyncIterator]() {} }) },
    session: { list: async () => [] },
  };
  const dispose = await plugin.setup(ctx);
  t.after(dispose);
  const caps = JSON.parse((await http(options.port, "/api/caps", { headers: { authorization: `Bearer ${options.token}` } })).body);
  assert.equal(caps.question, false);
  const answer: ControlRequest = { action: "question", sessionID: "s", requestID: "q1", answers: [["x"]] };
  const res = await control(options.port, answer, options.token);
  assert.equal(res.status, 502);
  assert.match(res.body, /question\.reply|owner unavailable|not found/i);
});

test("a vanished permission clears the stale ask instead of leaving it waiting", async (t) => {
  const options = await config(t);
  const ctx = {
    options,
    event: {
      subscribe: () => ({
        async *[Symbol.asyncIterator]() {
          yield { type: "session.created", data: { sessionID: "s" } };
          yield { type: "permission.asked", data: { id: "per_1", sessionID: "s", permission: "shell", patterns: ["npm test"] } };
        },
      }),
    },
    session: { list: async () => [] },
    permission: {
      reply: async () => {
        throw new Error("Permission request not found: per_1");
      },
    },
  };
  const dispose = await plugin.setup(ctx);
  t.after(dispose);
  // let the event stream deliver the ask before clicking
  for (let i = 0; i < 20; i++) {
    const state = JSON.parse((await http(options.port, "/api/state", { headers: { authorization: `Bearer ${options.token}` } })).body);
    if (state.agents.find((a: any) => a.id === "s")?.waiting) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const res = await control(options.port, { action: "permission", sessionID: "s", requestID: "per_1", decision: "once" }, options.token);
  assert.equal(res.status, 502);
  assert.match(res.body, /not found/i);
  const state = JSON.parse((await http(options.port, "/api/state", { headers: { authorization: `Bearer ${options.token}` } })).body);
  const agent = state.agents.find((a: any) => a.id === "s");
  assert.ok(agent);
  assert.equal(agent.waiting, false, "the stale ask is cleared after the host says it is gone");
  assert.equal(agent.ask, undefined);
});

test("pending permissions are recovered when the office starts", async (t) => {
  const options = await config(t);
  let listed = 0;
  const ctx = {
    options,
    event: { subscribe: () => ({ async *[Symbol.asyncIterator]() {} }) },
    session: {
      list: async () => [{ id: "s", title: "Recovered", time: { created: Date.now(), updated: Date.now() } }],
    },
    permission: {
      list: async (args: any) => {
        listed++;
        assert.equal(args.sessionID, "s");
        return [{ id: "per_9", sessionID: "s", action: "shell", resources: ["npm test"] }];
      },
      reply: async () => {},
    },
  };
  const dispose = await plugin.setup(ctx);
  t.after(dispose);

  let agent: any;
  for (let i = 0; i < 20; i++) {
    const state = JSON.parse((await http(options.port, "/api/state", { headers: { authorization: `Bearer ${options.token}` } })).body);
    agent = state.agents.find((a: any) => a.id === "s");
    if (agent?.waiting) break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.equal(listed, 1);
  assert.ok(agent);
  assert.equal(agent.waiting, true);
  assert.equal(agent.ask?.id, "per_9");
  assert.equal(agent.ask?.title, "shell");
});

test("seeded sessions restore their cumulative usage from session.list", async (t) => {
  const options = await config(t);
  const ctx = {
    options,
    event: { subscribe: () => ({ async *[Symbol.asyncIterator]() {} }) },
    session: {
      list: async () => [{
        id: "s", title: "Usage", time: { created: Date.now(), updated: Date.now() },
        model: { id: "test-model" }, cost: 0.02, tokens: { input: 1000, output: 200, reasoning: 50 },
      }],
    },
    permission: { list: async () => [] },
  };
  const dispose = await plugin.setup(ctx);
  t.after(dispose);
  let agent: any;
  for (let i = 0; i < 20; i++) {
    const state = JSON.parse((await http(options.port, "/api/state", { headers: { authorization: `Bearer ${options.token}` } })).body);
    agent = state.agents.find((a: any) => a.id === "s");
    if (agent?.tokens) break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.ok(agent);
  assert.equal(agent.tokens, 1250);
  assert.equal(agent.cost, 0.02);
  assert.equal(agent.model, "test-model");
});
