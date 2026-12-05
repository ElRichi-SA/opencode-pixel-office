import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

test("the built plugin stays within the size budget", () => {
  const file = readFileSync("dist/pixel-office.js");
  assert.ok(file.byteLength < 1_500_000, `raw bundle is ${file.byteLength} bytes (budget 1.5 MB)`);
  const gz = gzipSync(file).byteLength;
  assert.ok(gz < 400_000, `gzip bundle is ${gz} bytes (budget 400 KB)`);
});
