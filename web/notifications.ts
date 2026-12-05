// Browser notifications for approvals, questions, failures and stuck agents.
// Delivery and the document title are injected so the logic is testable and degrades without DOM APIs.

import type { Agent } from "../src/types.ts";
import { t } from "./i18n.ts";

export interface NoticeHooks {
  /** only deliver while the page is in the background; the badge always updates */
  hidden?: () => boolean;
  deliver?: (title: string, body: string, tag: string) => void;
  setTitle?: (title: string) => void;
  /** a busy agent with no activity for this long counts as stuck */
  idleMs?: number;
}

export interface NoticeResult {
  /** approvals + questions + failures + stuck agents */
  pending: number;
  /** notifications actually delivered in this update */
  sent: number;
}

const STUCK_MS = 10 * 60_000;
const MAX_SEEN = 1000;

export class Notices {
  enabled = false;
  private seen = new Set<string>();
  private seeded = false;
  private title = "";
  private hooks: NoticeHooks;

  constructor(hooks: NoticeHooks = {}) {
    this.hooks = hooks;
  }

  /** Called on every render tick with the current agents (server clock). */
  update(agents: Iterable<Agent>, now: number): NoticeResult {
    const ask: { key: string; title: string; body: string; tag: string }[] = [];
    const failures: typeof ask = [];
    const stuck: typeof ask = [];
    for (const a of agents) {
      const name = a.name || "agent";
      if (a.ask?.id) {
        const kind = a.ask.kind === "question" ? t("notifQuestion") : t("notifApproval");
        ask.push({
          key: `ask:${a.id}:${a.ask.id}`,
          title: kind,
          body: `${name}: ${a.ask.title}${a.ask.detail ? ` · ${a.ask.detail}` : ""}`.slice(0, 280),
          tag: `ask:${a.ask.id}`,
        });
      }
      if (a.failure) {
        failures.push({
          key: `fail:${a.id}:${a.failure.at}`,
          title: t("notifFailed"),
          body: `${name}: ${a.failure.message}`.slice(0, 280),
          tag: `fail:${a.id}:${a.failure.at}`,
        });
      }
      const idleMs = this.hooks.idleMs ?? STUCK_MS;
      const stuckNow = (a.status === "busy" || a.status === "retry") && !a.waiting && now - a.lastActivityAt > idleMs;
      if (stuckNow) {
        stuck.push({
          key: `stuck:${a.id}:${a.lastActivityAt}`,
          title: t("notifNoActivity"),
          body: t("notifNoActivityBody", { name, min: Math.round(idleMs / 60_000) }),
          tag: `stuck:${a.id}:${a.lastActivityAt}`,
        });
      }
    }

    const pending = ask.length + failures.length + stuck.length;
    this.setTitle(pending ? `(${pending}) Pixel Office` : "Pixel Office");

    let sent = 0;
    const batch = [...ask, ...failures, ...stuck];
    if (!this.seeded) {
      // nothing that was already waiting when the page opened should pop up
      for (const item of batch) this.remember(item.key);
      this.seeded = true;
      return { pending, sent };
    }
    for (const item of batch) {
      if (this.seen.has(item.key)) continue;
      this.remember(item.key);
      if (!this.enabled || !(this.hooks.hidden?.() ?? true)) continue;
      try {
        this.hooks.deliver?.(item.title, item.body, item.tag);
        sent++;
      } catch {
        // a blocked notification must never break the office
      }
    }
    return { pending, sent };
  }

  /** Forget old keys when the office resets for a fresh page load. */
  reset() {
    this.seen.clear();
    this.seeded = false;
  }

  private remember(key: string) {
    this.seen.add(key);
    if (this.seen.size > MAX_SEEN) this.seen.delete(this.seen.values().next().value!);
  }

  private setTitle(title: string) {
    if (title === this.title) return;
    this.title = title;
    this.hooks.setTitle?.(title);
  }
}
