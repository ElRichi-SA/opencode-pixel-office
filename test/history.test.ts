import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadHistory, saveHistory } from "../src/history.ts";
import type { StoredActivity } from "../src/types.ts";

const now = Date.now();

function record(id: string, start: number, end: number, name = id): StoredActivity {
  return {
    id, name, title: "Task", roomId: "r", roomTitle: "Room", roomDirectory: "/work",
    firstObservedAt: start, intervals: [{ state: "working", start, end }],
    outcome: "completed", archived: true, updatedAt: end, tokens: 120, cost: 0.01,
  };
}

function tempFile(t: import("node:test").TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "po-history-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, "history.jsonl");
}

test("history saves atomically with mode 600 and loads the last record per agent", (t) => {
  const file = tempFile(t);
  const wrote = saveHistory([record("ses_a", now - 3_000_000, now - 2_000_000)], file, now);
  assert.ok(wrote > 0);
  if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o777, 0o600);

  writeFileSync(
    file,
    [
      JSON.stringify(record("ses_a", now - 3_000_000, now - 2_000_000, "old")),
      JSON.stringify(record("ses_a", now - 1_000_000, now - 900_000, "new")),
      "{broken",
      JSON.stringify(record("ses_old", now - 8 * 24 * 3_600_000, now - 8 * 24 * 3_600_000 + 1000)),
    ].join("\n"),
  );
  const loaded = loadHistory(file, now);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].name, "new");
  assert.equal(loaded[0].intervals[0].end, now - 900_000);
  assert.equal(loaded[0].tokens, 120);
  assert.equal(loaded[0].cost, 0.01);
});

test("history drops invalid intervals and caps the file", (t) => {
  const file = tempFile(t);
  const bad = {
    ...record("ses_bad", now - 1000, now),
    intervals: [{ state: "working", start: now, end: now - 1 }, { state: "nope", start: 1, end: 2 }],
  } as unknown as StoredActivity;
  saveHistory([bad], file, now);
  assert.deepEqual(loadHistory(file, now), []);

  const many = Array.from({ length: 1200 }, (_, i) => record("ses_a" + i, now - 1000 - i, now - i));
  saveHistory(many, file, now);
  const text = readFileSync(file, "utf8");
  assert.ok(Buffer.byteLength(text) < 10 * 1024 * 1024);
  assert.ok(loadHistory(file, now).length <= 1000);
});
