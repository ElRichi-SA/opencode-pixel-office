import { test } from "node:test";
import assert from "node:assert/strict";
import { DONE_TTL, Store, delegationTarget, nameFromTitle } from "../src/store.ts";
import type { Op } from "../src/types.ts";

function setup() {
  let now = 1_000_000;
  const store = new Store(() => now);
  const ops: Op[] = [];
  const ev = (type: string, properties: unknown) => {
    const out = store.apply({ type, properties });
    ops.push(...out);
    return out;
  };
  return { store, ops, ev, advance: (ms: number) => (now += ms), tick: () => store.tick() };
}

test("root session becomes a room with an orchestrator", () => {
  const { store, ev } = setup();
  ev("session.created", { info: { id: "root", title: "Fix auth", directory: "/srv/app" } });
  assert.equal(store.rooms.get("root")?.title, "Fix auth");
  assert.equal(store.agent("root")?.name, "orchestrator");
  assert.equal(store.agent("root")?.roomId, "root");
});

test("child session joins parent room, emits delegate, finishes as done and is pruned", () => {
  const { store, ev, advance, tick } = setup();
  ev("session.created", { info: { id: "root", title: "Fix auth" } });
  const out = ev("session.created", { info: { id: "c1", parentID: "root", agent: "explorer", title: "Find auth (@explorer subagent)" } });
  assert.ok(out.some((o) => o.op === "delegate" && o.from === "root" && o.to === "c1" && o.label === "explorer"));
  const c = store.agent("c1")!;
  assert.equal(c.roomId, "root");
  assert.equal(c.name, "explorer");

  ev("session.status", { sessionID: "c1", status: { type: "busy" } });
  assert.equal(store.agent("c1")?.status, "busy");
  ev("session.idle", { sessionID: "c1" });
  assert.equal(store.agent("c1")?.status, "done");

  advance(DONE_TTL + 1);
  const pruned = tick();
  assert.ok(pruned.some((o) => o.op === "agent-remove" && o.id === "c1"));
  assert.equal(store.has("c1"), false);
});

test("root idle stays idle, error sticks until busy", () => {
  const { store, ev } = setup();
  ev("session.created", { info: { id: "root" } });
  ev("session.status", { sessionID: "root", status: { type: "busy" } });
  ev("session.idle", { sessionID: "root" });
  assert.equal(store.agent("root")?.status, "idle");
  ev("session.error", { sessionID: "root", error: { name: "APIError", data: { message: "rate limited" } } });
  assert.equal(store.agent("root")?.status, "error");
  ev("session.idle", { sessionID: "root" });
  assert.equal(store.agent("root")?.status, "error");
  ev("session.status", { sessionID: "root", status: { type: "busy" } });
  assert.equal(store.agent("root")?.status, "busy");
});

test("tool parts set current tool, log once, and show delegation target", () => {
  const { store, ev, ops } = setup();
  ev("session.created", { info: { id: "root" } });
  const part = (status: string, extra: object = {}) => ({
    part: { id: "p1", sessionID: "root", messageID: "m1", type: "tool", tool: "task", callID: "call1", state: { status, input: { subagent_type: "librarian", description: "Look up docs" }, ...extra } },
  });
  ev("message.part.updated", part("pending"));
  ev("message.part.updated", part("running"));
  ev("message.part.updated", part("running"));
  ev("message.part.updated", part("completed", { output: "ok", title: "done" }));
  const a = store.agent("root")!;
  assert.equal(a.tool?.state, "completed");
  assert.match(a.tool!.title, /@librarian/);
  const toolLogs = ops.filter((o) => o.op === "feed" && o.entry.kind === "tool");
  assert.equal(toolLogs.length, 1);
});

test("assistant text updates snippet; user text logs a prompt", () => {
  const { store, ev, ops } = setup();
  ev("session.created", { info: { id: "c", parentID: "root" } });
  ev("message.updated", { info: { id: "u1", sessionID: "c", role: "user", agent: "fixer" } });
  ev("message.part.updated", { part: { id: "t0", sessionID: "c", messageID: "u1", type: "text", text: "Fix the bug in login.ts" } });
  ev("message.updated", { info: { id: "a1", sessionID: "c", role: "assistant", agent: "fixer", modelID: "glm", cost: 0.01, tokens: { input: 100, output: 50, reasoning: 0, cache: { read: 0, write: 0 } } } });
  ev("message.part.updated", { part: { id: "t1", sessionID: "c", messageID: "a1", type: "text", text: "Looking at login.ts now", time: { start: 1, end: 2 } } });
  const a = store.agent("c")!;
  assert.equal(a.name, "fixer");
  assert.equal(a.tokens, 150);
  assert.equal(a.snippet?.text, "Looking at login.ts now");
  assert.ok(ops.some((o) => o.op === "feed" && o.entry.kind === "prompt"));
  assert.ok(ops.some((o) => o.op === "feed" && o.entry.kind === "text"));
});

test("child seen before its parent link is folded into the real room", () => {
  const { store, ev } = setup();
  ev("message.part.updated", { part: { id: "x", sessionID: "orphan", messageID: "m", type: "text", text: "hi" } });
  assert.ok(store.rooms.has("orphan"));
  ev("session.created", { info: { id: "root", title: "Main" } });
  ev("session.updated", { info: { id: "orphan", parentID: "root", agent: "oracle" } });
  assert.equal(store.rooms.has("orphan"), false);
  assert.equal(store.agent("orphan")?.roomId, "root");
  assert.equal(store.agent("orphan")?.name, "oracle");
});

test("deleting a root removes its room and agents", () => {
  const { store, ev } = setup();
  ev("session.created", { info: { id: "root" } });
  ev("session.created", { info: { id: "c", parentID: "root" } });
  ev("session.deleted", { info: { id: "root" } });
  assert.equal(store.rooms.size, 0);
  assert.equal(store.has("c"), false);
});

test("todos, permission waiting, malformed events", () => {
  const { store, ev } = setup();
  ev("session.created", { info: { id: "root" } });
  ev("todo.updated", { sessionID: "root", todos: [{ content: "a", status: "completed" }, { content: "b", status: "pending" }] });
  assert.equal(store.agent("root")?.todos.length, 2);
  ev("permission.asked", { id: "p", sessionID: "root", permission: "bash" });
  assert.equal(store.agent("root")?.waiting, true);
  ev("permission.replied", { sessionID: "root", requestID: "p", reply: "once" });
  assert.equal(store.agent("root")?.waiting, false);
  assert.deepEqual(store.apply({ type: "message.part.updated", properties: null }), []);
  assert.deepEqual(store.apply({} as never), []);
});

test("helpers", () => {
  assert.equal(nameFromTitle("Find stuff (@explorer subagent)"), "explorer");
  assert.equal(nameFromTitle("plain"), undefined);
  assert.equal(delegationTarget("task", { subagent_type: "fixer" }), "fixer");
  assert.equal(delegationTarget("background_output", { task_id: "x" }), undefined);
});

for (const initial of ["busy", "idle", "error"] as const) {
  test(`idle clears approval and emits it when previous status is ${initial}`, () => {
    const { store, ev } = setup();
    ev("session.created", { info: { id: "root" } });
    if (initial === "error") ev("session.error", { sessionID: "root", error: { message: "failed" } });
    else ev("session.status", { sessionID: "root", status: { type: initial } });
    ev("permission.asked", { sessionID: "root", id: "request-1", permission: "bash" });
    const ops = ev("session.idle", { sessionID: "root" });
    assert.equal(store.agent("root")?.waiting, false);
    assert.equal(store.agent("root")?.ask, undefined);
    assert.ok(ops.some((o) => o.op === "agent" && !o.agent.waiting && !o.agent.ask));
    ev("permission.replied", { sessionID: "root", requestID: "request-1" });
    assert.equal(store.agent("root")?.ask, undefined);
  });
}

test("interruption clears a child's question before it becomes done", () => {
  const { store, ev } = setup();
  ev("session.created", { info: { id: "child", parentID: "root" } });
  ev("question.asked", { sessionID: "child", id: "q1", title: "Continue?" });
  ev("session.error", { sessionID: "child", error: { name: "MessageAbortedError" } });
  assert.equal(store.agent("child")?.status, "done");
  assert.equal(store.agent("child")?.waiting, false);
  assert.equal(store.agent("child")?.ask, undefined);
});

test("asks carry request ids and details; write tools collect files", () => {
  const { store, ev } = setup();
  ev("session.created", { info: { id: "s" } });
  ev("permission.asked", { id: "per_1", sessionID: "s", permission: "bash", patterns: ["npm install x"] });
  assert.deepEqual(store.agent("s")?.ask, { kind: "permission", id: "per_1", title: "bash", detail: "npm install x" });
  ev("permission.replied", { sessionID: "s", requestID: "per_1", reply: "once" });
  assert.equal(store.agent("s")?.ask, undefined);
  ev("question.asked", { id: "q1", sessionID: "s", questions: [{ question: "Welche DB?", options: [{ label: "SQLite" }, { label: "Postgres" }] }] });
  assert.deepEqual(store.agent("s")?.ask?.options, ["SQLite", "Postgres"]);

  const tool = (callID: string, status: string, input: object) =>
    ev("message.part.updated", { part: { id: callID, sessionID: "s", messageID: "m", type: "tool", tool: "edit", callID, state: { status, input } } });
  tool("c1", "running", { filePath: "/x/a.ts" });
  tool("c1", "completed", {});
  tool("c2", "running", { filePath: "/x/b.ts" });
  tool("c2", "completed", {});
  tool("c3", "running", { filePath: "/x/a.ts" });
  tool("c3", "completed", {});
  tool("c3", "completed", {});
  const a = store.agent("s")!;
  assert.equal(a.edits, 3);
  assert.deepEqual(a.files, ["/x/b.ts", "/x/a.ts"]);
});

test("full message text is kept for the conversation viewer, not just the snippet", () => {
  const { store, ev } = setup();
  ev("session.created", { info: { id: "s", title: "Answer" } });
  ev("message.updated", { info: { id: "m1", sessionID: "s", role: "assistant" } });
  const long = "Resultado completo: " + "x".repeat(400);
  ev("message.part.updated", { part: { id: "p1", sessionID: "s", messageID: "m1", type: "text", text: "Resultado", time: { start: 1 } } });
  ev("message.part.updated", { part: { id: "p1", sessionID: "s", messageID: "m1", type: "text", text: long, time: { start: 1, end: 2 } } });
  ev("message.part.updated", { part: { id: "p2", sessionID: "s", messageID: "m1", type: "reasoning", text: "pensando", time: { start: 1, end: 2 } } });
  ev("message.updated", { info: { id: "m2", sessionID: "s", role: "user" } });
  ev("message.part.updated", { part: { id: "p3", sessionID: "s", messageID: "m2", type: "text", text: "Hazlo", time: { start: 1, end: 2 } } });

  const tx = store.transcript("s")!;
  assert.equal(tx.entries.length, 3);
  const answer = tx.entries.find((t) => t.id === "p1")!;
  assert.equal(answer.role, "assistant");
  assert.equal(answer.text, long, "cumulative streaming updates replace, full text preserved");
  assert.equal(answer.done, true);
  assert.equal(tx.entries.find((t) => t.id === "p3")?.role, "user");
  assert.equal(tx.entries.find((t) => t.id === "p2")?.kind, "think");
  assert.ok((store.agent("s")?.txRev ?? 0) >= 4);
  assert.equal(store.transcript("unknown"), undefined);
});

test("inbox events maintain the queued orders shown for a session", () => {
  const { store, ev } = setup();
  ev("session.created", { info: { id: "s" } });
  ev("session.inbox", { sessionID: "s", id: "i1", text: "Primera orden", delivery: "steer", state: "enqueued" });
  ev("session.inbox", { sessionID: "s", id: "i2", text: "Segunda", delivery: "queue", state: "enqueued" });
  assert.deepEqual(store.agent("s")?.queue?.map((q) => q.id), ["i1", "i2"]);
  assert.equal(store.agent("s")?.queue?.[0].delivery, "steer");
  ev("session.inbox", { sessionID: "s", id: "i1", state: "delivered" });
  assert.deepEqual(store.agent("s")?.queue?.map((q) => q.id), ["i2"]);
  ev("session.inbox", { sessionID: "s", id: "i2", state: "cancelled" });
  assert.deepEqual(store.agent("s")?.queue, []);
  for (let i = 0; i < 25; i++) ev("session.inbox", { sessionID: "s", id: "n" + i, text: "x", state: "enqueued" });
  assert.equal(store.agent("s")?.queue?.length, 20, "bounded per agent");
});

test("activity export/import restores the timeline without prompts", () => {
  const { store, ev, advance } = setup();
  ev("session.created", { info: { id: "s", title: "Persisted task", directory: "/work/app" } });
  ev("session.status", { sessionID: "s", status: { type: "busy" } });
  ev("message.updated", { info: { id: "m1", sessionID: "s", role: "assistant", tokens: { input: 100, output: 20, reasoning: 0 }, cost: 0.01 } });
  advance(1000);
  ev("session.idle", { sessionID: "s" });
  const exported = store.exportActivity();
  assert.equal(exported.length, 1);
  assert.equal(exported[0].roomTitle, "Persisted task");
  assert.ok(exported[0].intervals.every((i) => i.end !== undefined));
  assert.equal(exported[0].tokens, 120);
  assert.equal(exported[0].cost, 0.01);
  assert.equal(JSON.stringify(exported).includes("feed"), false);
  assert.equal(JSON.stringify(exported).includes("text"), false);

  const restored = new Store(() => 1_000_000 + 5000);
  restored.importHistory(exported, 1_000_000 + 5000);
  const snapshot = restored.snapshot();
  assert.equal(snapshot.history.length, 1);
  assert.equal(snapshot.history[0].agent.id, "s");
  assert.equal(snapshot.history[0].agent.title, "Persisted task");
  assert.equal(snapshot.history[0].agent.tokens, 120);
  assert.equal(snapshot.history[0].agent.cost, 0.01);
  assert.equal(snapshot.rooms[0].directory, "/work/app");
  assert.equal(snapshot.agents.length, 0, "restored history stays archived");
});

test("importing the same history twice does not duplicate intervals", () => {
  const { store, ev, advance } = setup();
  ev("session.created", { info: { id: "s", title: "One" } });
  ev("session.status", { sessionID: "s", status: { type: "busy" } });
  advance(1000);
  ev("session.idle", { sessionID: "s" });
  const exported = store.exportActivity();
  const restored = new Store(() => 1_000_000 + 5000);
  restored.importHistory(exported, 1_000_000 + 5000);
  restored.importHistory(exported, 1_000_000 + 6000);
  assert.equal(restored.snapshot().history[0].intervals.length, exported[0].intervals.length);
});

test("a live session event unarchives an imported history record", () => {
  const restored = new Store(() => 2_000_000);
  restored.importHistory([{
    id: "ses_x", name: "orchestrator", title: "Old task", roomId: "ses_x",
    roomTitle: "Old task", roomDirectory: "/work", firstObservedAt: 1_000_000,
    intervals: [{ state: "working", start: 1_100_000, end: 1_200_000 }],
    outcome: "completed", archived: true, updatedAt: 1_200_000,
  }], 2_000_000);
  assert.equal(restored.snapshot().agents.length, 0);
  restored.apply({ type: "session.created", properties: { info: { id: "ses_x", title: "Live again" } } });
  const agent = restored.agent("ses_x");
  assert.ok(agent);
  assert.equal(agent.status, "idle");
  assert.equal(agent.title, "Live again");
  assert.equal(restored.snapshot().agents.length, 1);
});

test("archiving a finished subagent keeps its usage and later messages add to the total", () => {
  const { store, ev, advance, tick } = setup();
  ev("session.created", { info: { id: "root" } });
  ev("session.created", { info: { id: "child", parentID: "root" } });
  ev("session.status", { sessionID: "child", status: { type: "busy" } });
  ev("message.updated", { info: { id: "m1", sessionID: "child", role: "assistant", tokens: { input: 100, output: 20, reasoning: 5 }, cost: 0.01 } });
  assert.equal(store.agent("child")?.tokens, 125);
  ev("session.idle", { sessionID: "child" });
  advance(DONE_TTL + 1);
  tick();
  assert.equal(store.agent("child"), undefined, "finished subagent leaves the live canvas");
  const record = store.snapshot().history.find((h) => h.agent.id === "child");
  assert.equal(record?.agent.tokens, 125, "history keeps the usage");

  ev("session.updated", { info: { id: "child", time: { updated: 1_000_000 } } });
  assert.equal(store.agent("child")?.tokens, 125, "reviving keeps the previous total");
  ev("message.updated", { info: { id: "m2", sessionID: "child", role: "assistant", tokens: { input: 10, output: 0, reasoning: 0 }, cost: 0.001 } });
  assert.equal(store.agent("child")?.tokens, 135, "new usage adds to the archived baseline");
});
