// Token/cost summary for the current room (and all rooms) with an optional budget warning.

import type { Agent } from "../src/types.ts";
import type { ClientState } from "./state.ts";
import { swap } from "./dom.ts";
import { t } from "./i18n.ts";

export interface UsageRow {
  id: string;
  name: string;
  roomId: string;
  tokens: number;
  cost: number;
}

export interface UsageSummary {
  tokens: number;
  cost: number;
  rows: UsageRow[];
}

/** Live agents win over their retained history record; finished subagents still count. */
export function usageAgents(agents: Iterable<Agent>, history: Iterable<{ agent: Agent }>): Agent[] {
  const byId = new Map<string, Agent>();
  for (const record of history) byId.set(record.agent.id, record.agent);
  for (const agent of agents) byId.set(agent.id, agent);
  return [...byId.values()];
}

export function usageSummary(agents: Iterable<Agent>, roomId?: string): UsageSummary {
  let tokens = 0;
  let cost = 0;
  const rows: UsageRow[] = [];
  for (const a of agents) {
    if (roomId && a.roomId !== roomId) continue;
    tokens += a.tokens;
    cost += a.cost;
    if (a.tokens || a.cost) rows.push({ id: a.id, name: a.name, roomId: a.roomId, tokens: a.tokens, cost: a.cost });
  }
  rows.sort((x, y) => y.cost - x.cost || y.tokens - x.tokens);
  return { tokens, cost, rows };
}

const money = (n: number) => (n >= 0.01 ? `$${n.toFixed(3)}` : n > 0 ? `$${n.toFixed(4)}` : "$0");
const tokens = (n: number) => (n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(n));

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

export class Usage {
  private list: HTMLElement;
  private total: HTMLElement;

  constructor(list: HTMLElement, total: HTMLElement) {
    this.list = list;
    this.total = total;
  }

  render(state: ClientState, roomId?: string) {
    const agents = usageAgents(state.agents.values(), state.history.values());
    const room = usageSummary(agents, roomId);
    const all = usageSummary(agents);
    this.total.textContent = `${tokens(room.tokens)} · ${money(room.cost)}`;
    const parts: HTMLElement[] = [];
    const stats = el("div", "usage-stats");
    stats.append(el("span", "", t("thisRoom", { tokens: tokens(room.tokens), cost: money(room.cost) })));
    stats.append(el("span", "muted-inline", t("allRooms", { tokens: tokens(all.tokens), cost: money(all.cost) })));
    parts.push(stats);
    if (state.budget) {
      const over = room.cost > state.budget;
      parts.push(el("div", over ? "fb err" : "muted-inline", t("budget", { amount: money(state.budget), state: t(over ? "exceeded" : "budgetOk") })));
    }
    if (room.rows.length) {
      const table = el("div", "usage-table");
      for (const row of room.rows.slice(0, 8)) {
        const line = el("div", "usage-row");
        line.append(el("span", "usage-name", row.name), el("span", "usage-tokens", tokens(row.tokens)), el("span", "usage-cost", money(row.cost)));
        line.title = row.id;
        table.append(line);
      }
      parts.push(table);
    } else {
      parts.push(el("div", "muted", t("noUsage")));
    }
    swap(this.list, parts);
  }
}
