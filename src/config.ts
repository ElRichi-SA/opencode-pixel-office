import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { AgentStyle } from "./types.ts";

export interface Config {
  port: number;
  host: string;
  token?: string;
  /** optional read-only token; requires `token` to be meaningful */
  viewerToken?: string;
  /** host names accepted without a token besides loopback and IP addresses */
  allowedHosts: string[];
  /** write event samples to the opencode log dir (contains snippets of prompts and commands) */
  debug: boolean;
  /** per-agent seat/look overrides, validated */
  agentStyles: Record<string, AgentStyle>;
  /** optional USD budget; the UI only warns, it never stops an agent */
  budget?: number;
  /** UI language (en, es) */
  locale: "en" | "es";
  /** expose Prometheus metrics at /metrics */
  metrics: boolean;
  /** persist activity history across restarts (metadata only; opt-out) */
  persistHistory: boolean;
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

const list = (v: unknown): string[] | undefined => {
  if (Array.isArray(v)) return v.map(String).map((s) => s.trim()).filter(Boolean);
  const s = str(v);
  return s ? s.split(",").map((x) => x.trim()).filter(Boolean) : undefined;
};

const flag = (v: unknown): boolean | undefined => {
  if (typeof v === "boolean") return v;
  const s = str(v)?.toLowerCase();
  return s === undefined ? undefined : ["1", "true", "yes", "on"].includes(s);
};

export const ZONES = ["boss", "library", "oracle", "studio", "workbench", "review", "open", "temp"] as const;
export const ACCESSORIES = ["crown", "cap", "glasses", "hardhat", "beret", "wizard", "visor", "headset", "none"] as const;
const HEX = /^#[0-9a-fA-F]{3,8}$/;

/** The `agents` map is cosmetic; invalid keys/values are dropped instead of breaking the office. */
export function agentStyles(v: unknown): Record<string, AgentStyle> {
  if (!isRec(v)) return {};
  const out: Record<string, AgentStyle> = {};
  for (const [rawName, raw] of Object.entries(v)) {
    const name = rawName.trim();
    if (!name || name.length > 80 || !isRec(raw)) continue;
    const style: AgentStyle = {};
    if (typeof raw.zone === "string" && (ZONES as readonly string[]).includes(raw.zone)) style.zone = raw.zone;
    if (typeof raw.label === "string" && raw.label.trim()) style.label = raw.label.trim().slice(0, 40);
    if (typeof raw.shirt === "string" && HEX.test(raw.shirt)) style.shirt = raw.shirt;
    if (typeof raw.acc === "string" && (ACCESSORIES as readonly string[]).includes(raw.acc)) style.acc = raw.acc;
    if (typeof raw.accColor === "string" && HEX.test(raw.accColor)) style.accColor = raw.accColor;
    if (Object.keys(style).length) out[name] = style;
  }
  return out;
}

/** opencode's config dir on every OS: $XDG_CONFIG_HOME/opencode, else ~/.config/opencode */
export function opencodeConfigDir(env: Record<string, string | undefined> = process.env): string {
  return join(str(env.XDG_CONFIG_HOME) ?? join(homedir(), ".config"), "opencode");
}

export const CONFIG_FILE = "pixel-office.json";

/** `<config dir>/pixel-office.json` — written by the installer; missing or broken files are ignored */
export function readConfigFile(env: Record<string, string | undefined> = process.env): Record<string, unknown> {
  try {
    const parsed = JSON.parse(readFileSync(join(opencodeConfigDir(env), CONFIG_FILE), "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Precedence: env vars > plugin options from opencode.json (`["opencode-pixel-office", { port, host, token }]`)
 * > pixel-office.json > defaults. The file exists because env vars set after opencode's background
 * service started never reach it.
 */
export function loadConfig(
  opts: Record<string, unknown> = {},
  env: Record<string, string | undefined> = process.env,
  file: Record<string, unknown> = readConfigFile(env),
): Config {
  const port = Number(env.PIXEL_OFFICE_PORT ?? opts.port ?? file.port ?? 4777);
  const budget = Number(env.PIXEL_OFFICE_BUDGET ?? opts.budget ?? file.budget);
  const controlToken = str(env.PIXEL_OFFICE_TOKEN) ?? str(opts.token) ?? str(file.token);
  const viewer = str(env.PIXEL_OFFICE_VIEWER_TOKEN ?? opts.viewerToken ?? file.viewerToken);
  return {
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 4777,
    host: str(env.PIXEL_OFFICE_HOST) ?? str(opts.host) ?? str(file.host) ?? "127.0.0.1",
    token: controlToken,
    viewerToken: viewer && controlToken && viewer !== controlToken ? viewer : undefined,
    allowedHosts: list(env.PIXEL_OFFICE_ALLOWED_HOSTS) ?? list(opts.allowedHosts) ?? list(file.allowedHosts) ?? [],
    debug: flag(env.PIXEL_OFFICE_DEBUG) ?? flag(opts.debug) ?? flag(file.debug) ?? false,
    agentStyles: agentStyles(opts.agents ?? file.agents),
    budget: Number.isFinite(budget) && budget > 0 ? budget : undefined,
    locale: (str(env.PIXEL_OFFICE_LOCALE ?? opts.locale ?? file.locale) ?? "en").toLowerCase().startsWith("es") ? "es" : "en",
    metrics: flag(env.PIXEL_OFFICE_METRICS ?? opts.metrics ?? file.metrics) ?? false,
    persistHistory: flag(env.PIXEL_OFFICE_PERSIST ?? opts.persistHistory ?? file.persistHistory) ?? true,
  };
}
