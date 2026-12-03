// Lazy conversation cache: the SSE snapshot stays small, full text is fetched per selected agent.

import type { TranscriptEntry } from "../src/types.ts";

export interface TranscriptView {
  entries: TranscriptEntry[];
  truncated: boolean;
}

export class Transcripts {
  private cache = new Map<string, { rev: number; view: TranscriptView }>();
  private inFlight = new Set<string>();
  private lastAt = new Map<string, number>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private fetcher: typeof fetch;
  private changed: () => void;
  private minGap: number;

  constructor(fetcher: typeof fetch = fetch, changed: () => void = () => {}, minGap = 700) {
    // Native browser fetch rejects a Transcripts instance as its receiver.
    this.fetcher = (...args) => fetcher(...args);
    this.changed = changed;
    this.minGap = minGap;
  }

  /** Cached conversation; requests a refresh when the agent's revision moved on. */
  get(id: string, rev?: number): TranscriptView | undefined {
    const cached = this.cache.get(id);
    if (!cached || (rev ?? 0) > cached.rev) this.refresh(id, rev);
    return cached?.view;
  }

  private refresh(id: string, rev?: number) {
    if (this.inFlight.has(id) || this.timers.has(id)) return;
    const wait = (this.lastAt.get(id) ?? 0) + this.minGap - Date.now();
    if (wait > 0) {
      const timer = setTimeout(() => {
        this.timers.delete(id);
        this.refresh(id, rev);
      }, wait);
      this.timers.set(id, timer);
      return;
    }
    this.inFlight.add(id);
    this.lastAt.set(id, Date.now());
    this.fetcher(`api/transcript?id=${encodeURIComponent(id)}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data: any) => {
        if (!data || typeof data.rev !== "number" || !Array.isArray(data.entries)) return;
        this.cache.set(id, { rev: data.rev, view: { entries: data.entries, truncated: !!data.truncated } });
        this.changed();
      })
      .catch(() => {
        // controls and the live feed keep working without the conversation
      })
      .finally(() => this.inFlight.delete(id));
  }
}
