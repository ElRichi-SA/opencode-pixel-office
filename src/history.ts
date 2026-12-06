// Opt-out activity-history persistence: only agent/room metadata, states and timestamps.
// No prompts, tool inputs/outputs or file contents are written.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { ActivityInterval, StoredActivity } from "./types.ts";

export const HISTORY_TTL = 7 * 24 * 60 * 60_000;
export const HISTORY_MAX_RECORDS = 1000;
export const HISTORY_MAX_BYTES = 10 * 1024 * 1024;
const MAX_INTERVALS = 5000;

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

export function historyFile(env: Record<string, string | undefined> = process.env): string {
  const base = str(env.XDG_DATA_HOME) ?? join(homedir(), ".local", "share");
  return join(base, "opencode", "pixel-office", "history.jsonl");
}

function cleanInterval(v: any, now: number): ActivityInterval | undefined {
  const start = num(v?.start);
  const end = num(v?.end);
  const state = str(v?.state);
  if (!start || !end || !state || end <= start || end < now - HISTORY_TTL) return;
  if (!["working", "retrying", "waiting", "idle", "failed"].includes(state)) return;
  return { state: state as ActivityInterval["state"], start, end };
}

export function cleanRecord(raw: any, now = Date.now()): StoredActivity | undefined {
  if (!raw || typeof raw.id !== "string" || !raw.id.startsWith("ses_") || raw.id.length > 128) return;
  const intervals = Array.isArray(raw.intervals)
    ? raw.intervals.map((i: unknown) => cleanInterval(i, now)).filter((i: ActivityInterval | undefined): i is ActivityInterval => !!i).slice(-MAX_INTERVALS)
    : [];
  if (!intervals.length) return;
  const first = num(raw.firstObservedAt) ?? intervals[0].start;
  const updated = num(raw.updatedAt) ?? Math.max(...intervals.map((i: ActivityInterval) => i.end!));
  return {
    id: raw.id,
    name: str(raw.name) ?? raw.id,
    title: str(raw.title),
    roomId: str(raw.roomId) ?? raw.id,
    roomTitle: str(raw.roomTitle) ?? "Session",
    roomDirectory: str(raw.roomDirectory) ?? "",
    firstObservedAt: first,
    intervals,
    outcome: str(raw.outcome),
    archived: raw.archived !== false,
    updatedAt: updated,
    tokens: num(raw.tokens) ?? 0,
    cost: num(raw.cost) ?? 0,
  };
}

/** Last record per agent wins; malformed lines and old intervals are ignored. */
export function loadHistory(file = historyFile(), now = Date.now()): StoredActivity[] {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const byId = new Map<string, StoredActivity>();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const record = cleanRecord(JSON.parse(line), now);
      if (record && record.updatedAt > now - HISTORY_TTL) byId.set(record.id, record);
    } catch {
      // a broken line must never break the office
    }
  }
  return [...byId.values()]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, HISTORY_MAX_RECORDS);
}

/** Atomic snapshot write (tmp + rename), mode 600. Returns the bytes written. */
export function saveHistory(records: StoredActivity[], file = historyFile(), now = Date.now()): number {
  const cleaned = records
    .map((r) => cleanRecord(r, now))
    .filter((r): r is StoredActivity => !!r)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, HISTORY_MAX_RECORDS);
  let lines = cleaned.map((record) => JSON.stringify(record));
  let text = lines.join("\n") + (lines.length ? "\n" : "");
  while (Buffer.byteLength(text) > HISTORY_MAX_BYTES && lines.length > 1) {
    lines = lines.slice(0, Math.max(1, Math.floor(lines.length * 0.8)));
    text = lines.join("\n") + "\n";
  }
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text, { mode: 0o600 });
  renameSync(tmp, file);
  return Buffer.byteLength(text);
}
