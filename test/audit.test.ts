import { test } from "node:test";
import assert from "node:assert/strict";
import { Audit } from "../web/audit.ts";
import { installDOM } from "./dom.ts";

test("the control log renders actions, results and failures", async (t) => {
  installDOM(t);
  const list = document.createElement("div");
  const count = document.createElement("span");
  const audit = new Audit(list, count, (async () => ({
    ok: true,
    json: async () => ({
      entries: [
        { at: Date.now(), action: "permission", sessionID: "ses_123456", requestID: "p1", decision: "once", detail: "bash", ok: true, ip: "local" },
        { at: Date.now(), action: "interrupt", sessionID: "ses_abcdef", ok: false, error: "host rejected", ip: "local" },
      ],
    }),
  })) as unknown as typeof fetch);
  await audit.refresh();
  assert.equal(count.textContent, "2");
  assert.match(list.textContent, /approval/);
  assert.match(list.textContent, /once · bash/);
  assert.match(list.textContent, /host rejected/);
  assert.equal(list.children.length, 2);
});
