import { test } from "node:test";
import assert from "node:assert/strict";
import { Transcripts } from "../web/transcripts.ts";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test("transcripts are cached per revision and refetched when the agent moves on", async () => {
  let rev = 1;
  const calls: string[] = [];
  let changes = 0;
  const transcripts = new Transcripts(
    (async (url: string) => {
      calls.push(String(url));
      return {
        ok: true,
        json: async () => ({
          id: "s", rev, truncated: rev === 2,
          entries: [{ id: "p" + rev, ts: 1, role: "assistant", kind: "text", text: "v" + rev, done: true }],
        }),
      };
    }) as unknown as typeof fetch,
    () => changes++,
    0,
  );

  assert.equal(transcripts.get("s", 1), undefined, "first read kicks off the fetch");
  await tick();
  await tick();
  assert.equal(transcripts.get("s", 1)?.entries[0].text, "v1");
  assert.equal(calls.length, 1);
  assert.equal(calls[0], "api/transcript?id=s");

  rev = 2;
  transcripts.get("s", 2);
  await tick();
  await tick();
  assert.equal(transcripts.get("s", 2)?.entries[0].text, "v2");
  assert.equal(transcripts.get("s", 2)?.truncated, true);
  assert.equal(calls.length, 2);
  assert.equal(changes, 2);
});

test("a failed transcript request does not break the cache", async () => {
  let fail = true;
  const transcripts = new Transcripts(
    (async () => (fail ? { ok: false, status: 404 } : { ok: true, json: async () => ({ rev: 1, entries: [], truncated: false }) })) as unknown as typeof fetch,
    () => {},
    0,
  );
  assert.equal(transcripts.get("x", 1), undefined);
  await tick();
  await tick();
  fail = false;
  transcripts.get("x", 1);
  await tick();
  await tick();
  assert.deepEqual(transcripts.get("x", 1)?.entries, []);
});
