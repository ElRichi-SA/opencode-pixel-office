import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.ts";

const defaults = { port: 4777, host: "127.0.0.1", token: undefined, allowedHosts: [], debug: false, agentStyles: {}, budget: undefined, viewerToken: undefined, locale: "en", metrics: false, persistHistory: true };

test("config precedence: env > plugin options > pixel-office.json > defaults", () => {
  assert.deepEqual(loadConfig({}, {}, {}), defaults);
  assert.deepEqual(loadConfig({}, {}, { port: 5000, host: "0.0.0.0", token: "file" }), { ...defaults, port: 5000, host: "0.0.0.0", token: "file" });
  assert.deepEqual(loadConfig({ port: 6000, token: "opt" }, {}, { port: 5000, host: "0.0.0.0", token: "file" }), {
    ...defaults,
    port: 6000,
    host: "0.0.0.0",
    token: "opt",
  });
  assert.deepEqual(loadConfig({ port: 6000 }, { PIXEL_OFFICE_PORT: "7000", PIXEL_OFFICE_TOKEN: "env" }, { token: "file" }), {
    ...defaults,
    port: 7000,
    token: "env",
  });
  assert.equal(loadConfig({}, { PIXEL_OFFICE_PORT: "99999" }, {}).port, 4777);
});

test("allowedHosts and debug accept lists, strings and flags", () => {
  assert.deepEqual(loadConfig({}, { PIXEL_OFFICE_ALLOWED_HOSTS: "box.tail1.ts.net, nas.local" }, {}).allowedHosts, ["box.tail1.ts.net", "nas.local"]);
  assert.deepEqual(loadConfig({}, {}, { allowedHosts: ["a.example"] }).allowedHosts, ["a.example"]);
  assert.equal(loadConfig({}, { PIXEL_OFFICE_DEBUG: "1" }, {}).debug, true);
  assert.equal(loadConfig({}, { PIXEL_OFFICE_DEBUG: "0" }, { debug: true }).debug, false);
  assert.equal(loadConfig({}, {}, { debug: true }).debug, true);
});

test("agent styles are validated and configured names win over invalid entries", () => {
  const styles = loadConfig({}, {}, {
    agents: {
      "jefe-oficina": { zone: "boss", label: "Jefe", shirt: "#3b5bdb", acc: "crown", accColor: "#ffd43b" },
      backend: { zone: "workbench" },
      badzone: { zone: "roof", label: "Roof" },
      badshirt: { shirt: "red", label: "Bad shirt" },
      empty: {},
      "  ": { zone: "boss" },
      broken: "nope",
    },
  }).agentStyles;
  assert.deepEqual(Object.keys(styles).sort(), ["backend", "badshirt", "badzone", "jefe-oficina"]);
  assert.deepEqual(styles["jefe-oficina"], { zone: "boss", label: "Jefe", shirt: "#3b5bdb", acc: "crown", accColor: "#ffd43b" });
  assert.equal(styles.badzone.zone, undefined);
  assert.equal(styles.badzone.label, "Roof");
  assert.equal(styles.badshirt.shirt, undefined);

  const opts = loadConfig({ agents: { mine: { label: "Mine" } } }, {}, { agents: { file: { label: "File" } } }).agentStyles;
  assert.deepEqual(Object.keys(opts), ["mine"]);
});

test("viewer tokens require a distinct control token, and budgets must be positive", () => {
  assert.equal(loadConfig({}, {}, { token: "ctrl", viewerToken: "view" }).viewerToken, "view");
  assert.equal(loadConfig({}, {}, { token: "same", viewerToken: "same" }).viewerToken, undefined);
  assert.equal(loadConfig({}, {}, { viewerToken: "view" }).viewerToken, undefined);
  assert.equal(loadConfig({ token: "a", viewerToken: "b" }, {}, {}).viewerToken, "b");
  assert.equal(loadConfig({}, {}, { budget: 5 }).budget, 5);
  assert.equal(loadConfig({}, {}, { budget: -1 }).budget, undefined);
  assert.equal(loadConfig({}, {}, { budget: "abc" }).budget, undefined);
});

test("locale accepts en/es and falls back to en", () => {
  assert.equal(loadConfig({}, {}, { locale: "es" }).locale, "es");
  assert.equal(loadConfig({}, {}, { locale: "ES" }).locale, "es");
  assert.equal(loadConfig({}, {}, { locale: "fr" }).locale, "en");
  assert.equal(loadConfig({}, { PIXEL_OFFICE_LOCALE: "es" }, {}).locale, "es");
});

test("metrics are opt-in", () => {
  assert.equal(loadConfig({}, {}, {}).metrics, false);
  assert.equal(loadConfig({}, {}, { metrics: true }).metrics, true);
  assert.equal(loadConfig({}, { PIXEL_OFFICE_METRICS: "1" }, {}).metrics, true);
  assert.equal(loadConfig({ metrics: true }, { PIXEL_OFFICE_METRICS: "0" }, {}).metrics, false);
});

test("history persistence is on by default and can be disabled", () => {
  assert.equal(loadConfig({}, {}, {}).persistHistory, true);
  assert.equal(loadConfig({}, { PIXEL_OFFICE_PERSIST: "0" }, {}).persistHistory, false);
  assert.equal(loadConfig({}, { PIXEL_OFFICE_PERSIST: "1" }, { persistHistory: false }).persistHistory, true);
});
