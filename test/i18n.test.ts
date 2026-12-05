import { test } from "node:test";
import assert from "node:assert/strict";
import { setLocale, t } from "../web/i18n.ts";

test("i18n falls back to English and interpolates variables", () => {
  setLocale("en");
  assert.equal(t("sendOrder"), "Send order");
  assert.equal(t("activeTotal", { busy: 2, total: 5 }), "2 active · 5 total");
  assert.equal(t("errorPrefix", { message: "boom" }), "Error: boom");

  setLocale("es");
  assert.equal(t("sendOrder"), "Enviar orden");
  assert.equal(t("activeTotal", { busy: 2, total: 5 }), "2 activos · 5 en total");
  assert.equal(t("observedSince", { time: "10:30" }), "Observado desde 10:30. Actividad anterior no disponible.");

  setLocale("fr");
  assert.equal(t("sendOrder"), "Send order", "unsupported locales fall back to English");
  setLocale("en");
});
