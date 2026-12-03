import { test } from "node:test";
import assert from "node:assert/strict";
import { Notices } from "../web/notifications.ts";
import type { Agent } from "../src/types.ts";

const agent = (over: Partial<Agent> = {}): Agent => ({
  id: "s", roomId: "r", name: "jefe-oficina", title: "Task",
  status: "busy", waiting: false, files: [], edits: 0, todos: [], tokens: 0, cost: 0,
  createdAt: 0, updatedAt: 0, lastActivityAt: 0, ...over,
});

function harness(hidden = true) {
  const sent: { title: string; body: string; tag: string }[] = [];
  const titles: string[] = [];
  const notices = new Notices({
    hidden: () => hidden,
    deliver: (title, body, tag) => sent.push({ title, body, tag }),
    setTitle: (title) => titles.push(title),
  });
  return { notices, sent, titles };
}

test("the first update seeds pending asks without notifying; new ones notify once", () => {
  const { notices, sent, titles } = harness();
  const ask = agent({ waiting: true, ask: { kind: "permission", id: "p1", title: "bash", detail: "npm test" } });
  assert.deepEqual(notices.update([ask], 1000), { pending: 1, sent: 0 });
  assert.equal(titles.at(-1), "(1) Pixel Office");
  notices.enabled = true;
  notices.update([ask], 2000);
  assert.deepEqual(sent, []);

  const next = agent({ id: "t", name: "backend-dev", waiting: true, ask: { kind: "question", id: "q1", title: "Which DB?" } });
  assert.deepEqual(notices.update([ask, next], 3000), { pending: 2, sent: 1 });
  assert.deepEqual(sent, [{ title: "Question", body: "backend-dev: Which DB?", tag: "ask:q1" }]);
  assert.equal(titles.at(-1), "(2) Pixel Office");

  notices.update([ask, next], 4000);
  assert.equal(sent.length, 1, "the same ask never repeats");
  notices.update([], 5000);
  assert.equal(titles.at(-1), "Pixel Office");
});

test("disabled alerts and a visible page still update the badge without delivering", () => {
  const off = harness();
  off.notices.update([], 0);
  off.notices.enabled = false;
  const ask = agent({ waiting: true, ask: { kind: "permission", id: "p1", title: "bash" } });
  assert.equal(off.notices.update([ask], 1000).sent, 0);
  off.notices.enabled = true;
  off.notices.update([ask], 2000);
  assert.equal(off.sent.length, 0, "enabling later must not replay old requests");

  const visible = harness(false);
  visible.notices.update([], 0);
  visible.notices.enabled = true;
  visible.notices.update([agent({ waiting: true, ask: { kind: "permission", id: "p2", title: "edit" } })], 1000);
  assert.equal(visible.sent.length, 0, "a focused page already shows the request");
});

test("failures and stuck agents are separate notices with stable keys", () => {
  const { notices, sent } = harness();
  notices.update([], 0);
  notices.enabled = true;
  const failed = agent({ status: "error", failure: { at: 5, message: "tool exploded" } });
  notices.update([failed], 1000);
  assert.deepEqual(sent.map((s) => s.tag), ["fail:s:5"]);
  notices.update([failed], 2000);
  assert.equal(sent.length, 1);

  const stuck = agent({ id: "s2", name: "frontend-dev", status: "busy", lastActivityAt: 0 });
  const late = 11 * 60_000;
  notices.update([failed, stuck], late);
  assert.deepEqual(sent.map((s) => s.tag), ["fail:s:5", "stuck:s2:0"]);
  assert.match(sent[1].body, /10 min/);
  notices.update([failed, stuck], late + 1000);
  assert.equal(sent.length, 2, "stuck stays deduplicated while lastActivityAt does not move");
});

test("a throwing delivery hook cannot break the update loop", () => {
  const notices = new Notices({
    hidden: () => true,
    deliver: () => {
      throw new Error("blocked by browser");
    },
  });
  notices.update([], 0);
  notices.enabled = true;
  const result = notices.update([agent({ waiting: true, ask: { kind: "permission", id: "p", title: "x" } })], 1);
  assert.equal(result.pending, 1);
  assert.equal(result.sent, 0);
});
