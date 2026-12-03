import { test } from "node:test";
import assert from "node:assert/strict";
import { lookOf, roleOf, setAgentStyles, teamOf } from "../web/roles.ts";

test("configured agents override looks, seats and team assignment", () => {
  setAgentStyles({
    "jefe-oficina": { zone: "boss", label: "Jefe", shirt: "#123456", acc: "crown", accColor: "#ffd43b" },
    "backend-dev": { zone: "workbench", label: "Backend" },
    weird: { zone: "roof" as never, acc: "jetpack" as never },
  });
  const boss = roleOf("jefe-oficina");
  assert.equal(boss.zone, "boss");
  assert.equal(boss.label, "Jefe");
  assert.equal(boss.shirt, "#123456");
  assert.equal(boss.acc, "crown");
  assert.equal(lookOf("jefe-oficina", "ses_1").shirt, "#123456", "looks use the configured shirt");
  assert.equal(roleOf("Jefe-Oficina").label, "Jefe", "names are case-insensitive");
  assert.equal(roleOf("backend-dev").zone, "workbench");
  assert.equal(teamOf("jefe-oficina"), "jefe-oficina");
  assert.equal(teamOf("backend-dev"), "backend-dev");
  assert.equal(roleOf("weird").zone, "open", "unknown zones fall back");
  assert.equal(roleOf("weird").acc, "none", "unknown accessories fall back");

  setAgentStyles({});
  assert.equal(roleOf("jefe-oficina").label, "jefe-oficina");
  assert.equal(teamOf("jefe-oficina"), undefined);
});
