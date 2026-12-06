import { test } from "node:test";
import assert from "node:assert/strict";
import { usageAgents, usageSummary } from "../web/usage.ts";
import type { Agent } from "../src/types.ts";

const agent = (id: string, roomId: string, tokens: number, cost = 0): Agent => ({
  id, roomId, name: id, title: id, status: "idle", waiting: false,
  files: [], edits: 0, todos: [], tokens, cost, createdAt: 0, updatedAt: 0, lastActivityAt: 0,
});

test("finished subagents stay in usage through the retained history", () => {
  const live = agent("root", "r", 100, 0.01);
  const done = agent("child", "r", 50, 0.02);
  const agents = usageAgents([live], [{ agent: done }]);
  const summary = usageSummary(agents);
  assert.equal(summary.tokens, 150);
  assert.equal(summary.cost, 0.03);
  assert.equal(summary.rows.length, 2);
  assert.equal(usageSummary(agents, "r").tokens, 150);
  assert.equal(usageSummary(agents, "other").tokens, 0);

  const liveAgain = agent("child", "r", 70, 0.05);
  assert.equal(usageSummary(usageAgents([liveAgain], [{ agent: done }])).tokens, 70, "a live agent wins over its history");
});
