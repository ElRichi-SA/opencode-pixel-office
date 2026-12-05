// Read-only control log: what the UI asked opencode to do, when, and whether it worked.

import type { AuditEntry } from "../src/types.ts";
import { swap } from "./dom.ts";
import { localeTag, t, type MessageKey } from "./i18n.ts";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

const LABEL: Record<string, MessageKey> = {
  permission: "auditApproval",
  interrupt: "auditStop",
  prompt: "auditOrder",
  question: "auditAnswer",
  "rate-limit": "auditRateLimit",
};

export class Audit {
  private list: HTMLElement;
  private count: HTMLElement;
  private fetcher: typeof fetch;
  private generation = 0;

  constructor(list: HTMLElement, count: HTMLElement, fetcher: typeof fetch = fetch) {
    this.list = list;
    this.count = count;
    this.fetcher = (...args) => fetcher(...args);
  }

  async refresh(): Promise<void> {
    const generation = ++this.generation;
    try {
      const res = await this.fetcher("api/audit", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      const entries: AuditEntry[] = Array.isArray(data?.entries) ? data.entries : [];
      if (generation === this.generation) this.render(entries.slice(0, 50));
    } catch {
      // the log is best effort; the office keeps working without it
    }
  }

  render(entries: AuditEntry[]) {
    this.count.textContent = String(entries.length);
    const rows = entries.map((entry) => {
      const row = el("div", "audit-row " + (entry.ok ? "ok" : "bad"));
      const head = el("div", "audit-head");
      const time = new Date(entry.at).toLocaleTimeString(localeTag(), { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      head.append(
        el("span", "audit-time", time),
        el("strong", "", LABEL[entry.action] ? t(LABEL[entry.action]) : entry.action),
        el("span", "audit-target", entry.sessionID ? "…" + entry.sessionID.slice(-6) : "—"),
      );
      const detail = el("div", "audit-detail", entry.error ?? ([entry.decision, entry.detail].filter(Boolean).join(" · ") || t("ok")));
      row.append(head, detail);
      row.title = `${entry.ip ?? "?"} · ${entry.requestID ?? ""}`;
      return row;
    });
    swap(this.list, rows.length ? rows : [el("div", "muted", t("noControls"))]);
  }
}
