// DOM side panel + room tabs. Everything goes through textContent (no innerHTML with data).

import type { Agent, Ask, ControlRequest, FeedEntry, Room } from "../src/types.ts";
import { lookOf, roleOf, STATUS_COLOR, STATUS_LABEL } from "./roles.ts";
import type { PersonInfo } from "./scene.ts";
import { avatarURL, iconURL, toolIcon, type IconName } from "./sprites.ts";
import type { ClientState } from "./state.ts";
import { swap } from "./dom.ts";
import { activityTotals, duration } from "./activity.ts";
import type { TranscriptView } from "./transcripts.ts";

const STALE_ROOM = 2 * 60 * 60 * 1000;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function img(src: string, cls: string, alt = ""): HTMLImageElement {
  const i = el("img", cls);
  i.src = src;
  i.alt = alt;
  return i;
}

/** Fixed child sections, each swapped on its own, so a changing feed never replaces the buttons above it. */
function sections(container: HTMLElement, n: number): HTMLElement[] {
  if (container.children.length !== n || !(container.firstElementChild as HTMLElement | null)?.classList.contains("sec")) {
    container.replaceChildren(...Array.from({ length: n }, () => el("div", "sec")));
  }
  return Array.from(container.children) as HTMLElement[];
}

const basename = (p: string) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;
const statusKey = (a: Agent) => (a.waiting ? "waiting" : a.status);
const roleLabel = (name: string) => roleOf(name).label;

/** Clipboard API needs a secure context; the LAN/HTTP fallback still lets the user copy an answer. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body?.append(area);
    area.select();
    const ok = document.execCommand?.("copy") ?? false;
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

function fmtTokens(n: number) {
  return n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(n);
}

function fmtAge(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return s + "s";
  if (s < 3600) return Math.round(s / 60) + "m";
  return Math.round(s / 3600) + "h";
}

function feedIcon(f: FeedEntry): IconName {
  switch (f.kind) {
    case "tool":
      return toolIcon(f.text.split(/[\s·]/)[0] ?? "");
    case "text":
      return "speech";
    case "think":
      return "think";
    case "prompt":
      return "paper";
    case "spawn":
      return "plane";
    case "error":
      return "alert";
    case "todo":
      return "clipboard";
    case "ask":
      return "question";
    default:
      return f.text === "done" ? "check" : "gear";
  }
}

function pill(key: string, text = STATUS_LABEL[key]) {
  const p = el("span", "pill " + key, text);
  p.style.setProperty("--c", STATUS_COLOR[key] ?? "#868e96");
  return p;
}

export interface PanelCallbacks {
  selectRoom(id: string): void;
  select(key: string | undefined): void;
  control(req: ControlRequest): Promise<void>;
  caps(): { control: boolean; question?: boolean; reason?: string };
  workerName(agentId: string): string | undefined;
  personInfo(key: string): PersonInfo | undefined;
  roster(): PersonInfo[];
  /** current search text and status filter (header controls) */
  search(): string;
  filter(): "all" | "waiting" | "failed" | "busy";
  /** full conversation for a session, fetched lazily by revision */
  transcript(id: string, rev?: number): TranscriptView | undefined;
  /** force a re-render after local UI changes (e.g. control feedback) */
  touch?(): void;
}

export class Panel {
  private state: ClientState;
  private cb: PanelCallbacks;
  private tabs = document.getElementById("rooms")!;
  private list = document.getElementById("agents")!;
  private detail = document.getElementById("detail")!;
  private showAll = document.getElementById("show-all") as HTMLInputElement;
  /** UI feedback for control actions, keyed by session id */
  private actions = new Map<string, { text: string; error?: boolean; armedStop?: number }>();
  /** composed orders survive re-renders, keyed like the feedback above */
  private drafts = new Map<string, string>();
  /** multi-select answers for questions, keyed by session + request */
  private answers = new Map<string, Set<string>>();
  /** batch approval armed until this timestamp */
  private armedAll = 0;
  /** inline session rename state */
  private renaming?: string;
  private renameDraft = "";
  /** delete confirmation per session */
  private deleteArmed = new Map<string, number>();

  constructor(state: ClientState, cb: PanelCallbacks) {
    this.state = state;
    this.cb = cb;
  }

  visibleRooms(current?: string): Room[] {
    const all = this.state.sortedRooms();
    const base = this.showAll.checked ? all : all.filter((r) => r.id === current || this.state.age(r.updatedAt) < STALE_ROOM || this.state.roomBusy(r.id));
    return base.filter((r) => this.roomMatches(r));
  }

  private statusMatches(a: Agent, mode: string): boolean {
    if (mode === "waiting") return a.waiting;
    if (mode === "failed") return a.status === "error" || !!a.failure;
    if (mode === "busy") return a.status === "busy" || a.status === "retry";
    return true;
  }

  private roomMatches(room: Room): boolean {
    const query = this.cb.search().trim().toLowerCase();
    const mode = this.cb.filter();
    const agents = this.state.roomAgents(room.id);
    const text = [room.title, room.directory, ...agents.map((a) => `${a.name} ${a.title ?? ""}`)].join(" ").toLowerCase();
    const queryHit = !query || text.includes(query);
    const statusHit = mode === "all" || agents.some((a) => this.statusMatches(a, mode));
    return queryHit && statusHit;
  }

  private agentMatches(a: Agent): boolean {
    const query = this.cb.search().trim().toLowerCase();
    const mode = this.cb.filter();
    if (!this.statusMatches(a, mode)) return false;
    if (!query) return true;
    const room = this.state.rooms.get(a.roomId);
    return [a.name, a.title ?? "", room?.title ?? "", room?.directory ?? ""].join(" ").toLowerCase().includes(query);
  }

  /** Filter rows but keep ancestors, so a matching subagent still shows its branch. */
  private filterAgents(all: Agent[]): Agent[] {
    if (!this.cb.search().trim() && this.cb.filter() === "all") return all;
    const byId = new Map(all.map((a) => [a.id, a]));
    const keep = new Set(all.filter((a) => this.agentMatches(a)));
    for (const a of [...keep]) {
      let parent = a.parentId ? byId.get(a.parentId) : undefined;
      while (parent) {
        keep.add(parent);
        parent = parent.parentId ? byId.get(parent.parentId) : undefined;
      }
    }
    return all.filter((a) => keep.has(a));
  }

  render(roomId: string | undefined, selected: string | undefined) {
    this.renderTabs(roomId);
    this.renderList(roomId, selected);
    if (selected?.startsWith("p:")) this.renderPerson(selected);
    else if (selected?.startsWith("t:")) this.renderTeam(selected.slice(2));
    else this.renderDetail(selected ? this.state.detailAgent(selected) : undefined);
  }

  private renderTabs(current?: string) {
    const rooms = this.visibleRooms(current);
    const nodes = rooms.map((r) => {
      const busy = this.state.roomBusy(r.id);
      const b = el("button", "tab" + (r.id === current ? " active" : "") + (busy ? " busy" : ""));
      b.dataset.id = r.id;
      if (r.id === current) b.setAttribute("aria-current", "true");
      b.title = `${r.directory}\n${r.title}`;
      // v2 session listings carry no title until the session gets one
      const title = r.title !== "Session" ? r.title : new Date(r.createdAt).toLocaleString([], { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      const agents = this.state.roomAgents(r.id).filter((a) => a.status !== "done").length;
      b.append(el("span", "dot"), el("span", "proj", basename(r.directory) || "—"), el("span", "ttl", title), el("span", "count", String(agents)));
      b.onclick = () => this.cb.selectRoom(r.id);
      return b;
    });
    swap(this.tabs, nodes.length ? nodes : [el("span", "muted", "no sessions")]);
  }

  private renderList(roomId: string | undefined, selected?: string) {
    const agents = this.filterAgents(roomId ? this.state.roomAgents(roomId) : []);
    const kids = new Map<string | undefined, Agent[]>();
    for (const a of agents) {
      const p = a.parentId && agents.some((x) => x.id === a.parentId) ? a.parentId : undefined;
      kids.set(p, [...(kids.get(p) ?? []), a]);
    }
    const rows: HTMLElement[] = [];
    const walk = (parent: string | undefined, depth: number) => {
      for (const a of (kids.get(parent) ?? []).sort((x, y) => x.createdAt - y.createdAt)) {
        rows.push(this.row(a, depth, a.id === selected));
        walk(a.id, depth + 1);
      }
    };
    walk(undefined, 0);
    const head = el("div", "list-head");
    const busy = agents.filter((a) => a.status === "busy" || a.status === "retry").length;
    head.append(el("span", "", "Assignments"), el("span", "muted-inline", `${busy} active · ${agents.length} total`));
    const pending = agents.filter((a) => a.waiting && a.ask?.kind === "permission" && a.ask.id);
    const nodes: HTMLElement[] = [head];
    if (pending.length && this.cb.caps().control) {
      const armed = this.armedAll > Date.now();
      const batch = el("div", "batch");
      const b = el("button", "btn ok2", armed ? `Approve ${pending.length} request${pending.length === 1 ? "" : "s"}?` : `Approve all (${pending.length})`);
      b.title = "Answer every pending permission in this room with Allow once";
      b.onclick = () => {
        if (!armed) {
          this.armedAll = Date.now() + 3000;
          this.cb.touch?.();
          return;
        }
        this.armedAll = 0;
        for (const a of pending) {
          this.run(a.id, { action: "permission", sessionID: a.id, requestID: a.ask!.id!, decision: "once" }, "approved");
        }
      };
      batch.append(b);
      nodes.push(batch);
    }
    const filtering = !!this.cb.search().trim() || this.cb.filter() !== "all";
    nodes.push(...(rows.length ? rows : [el("div", "muted", filtering ? "No matching assignments." : "No assignments right now.")]));

    const off = this.cb.roster().filter((p) => !p.agentId);
    if (off.length) {
      const h2 = el("div", "list-head");
      h2.append(el("span", "", "On a break"), el("span", "muted-inline", String(off.length)));
      nodes.push(h2);
      const grid = el("div", "breakroom");
      for (const p of off) {
        const b = el("button", "chip" + (p.key === selected ? " sel" : ""));
        b.dataset.id = p.key;
        if (p.key === selected) b.setAttribute("aria-current", "true");
        b.title = `${p.name} · ${p.status}`;
        b.append(img(avatarURL(p.look), "avatar sm", p.name), el("span", "", p.name));
        b.onclick = () => this.cb.select(p.key === selected ? undefined : p.key);
        grid.append(b);
      }
      nodes.push(grid);
    }

    // configured agents that have no session yet: the whole team is visible from the start
    const live = new Set([...this.state.agents.values()].map((a) => a.name));
    const idle = this.state.team.filter((t) => !live.has(t.name));
    if (idle.length) {
      const h2 = el("div", "list-head");
      h2.append(el("span", "", "Team"), el("span", "muted-inline", `${idle.length} ready`));
      nodes.push(h2);
      const grid = el("div", "breakroom");
      for (const t of idle) {
        const key = "t:" + t.name;
        const b = el("button", "chip" + (key === selected ? " sel" : ""));
        b.dataset.id = key;
        if (key === selected) b.setAttribute("aria-current", "true");
        b.title = t.description ?? t.name;
        b.append(img(avatarURL(lookOf(t.name, t.name)), "avatar sm", t.name), el("span", "", t.name));
        b.onclick = () => this.cb.select(key === selected ? undefined : key);
        grid.append(b);
      }
      nodes.push(grid);
    }
    swap(this.list, nodes);
  }

  private row(a: Agent, depth: number, selected: boolean) {
    const r = el("button", "agent" + (selected ? " sel" : "") + (a.status === "done" ? " done" : ""));
    r.dataset.id = a.id;
    r.style.setProperty("--depth", String(depth));
    if (selected) r.setAttribute("aria-current", "true");
    if (depth) r.append(el("span", "branch"));
    const worker = this.cb.personInfo(a.id);
    r.append(img(avatarURL(worker?.look ?? lookOf(a.name, a.id)), "avatar", a.name));
    const main = el("span", "main");
    const top = el("span", "top");
    top.append(el("span", "name", worker?.name ?? a.name), el("span", "role", `${roleLabel(a.name)} · ${a.name}`), pill(statusKey(a)));
    main.append(top);
    const live = a.tool && (a.tool.state === "running" || a.tool.state === "pending");
    const sub = el("span", "sub");
    if (a.waiting) sub.append(img(iconURL("question"), "ico"), document.createTextNode(a.ask?.title ?? "waiting for approval / an answer"));
    else if (live) sub.append(img(iconURL(toolIcon(a.tool!.name)), "ico"), document.createTextNode(`${a.tool!.name} · ${a.tool!.title}`));
    else if (a.snippet && a.status === "busy") sub.append(img(iconURL(a.snippet.kind === "think" ? "think" : "speech"), "ico"), document.createTextNode(a.snippet.text));
    else sub.append(document.createTextNode(`${fmtTokens(a.tokens)} tokens${a.edits ? ` · ${a.edits} edits` : ""}`));
    main.append(sub);
    r.append(main);
    r.onclick = () => this.cb.select(selected ? undefined : a.id);
    return r;
  }

  private renderPerson(key: string) {
    const p = this.cb.personInfo(key);
    if (!p) return this.renderDetail(undefined);
    const head = el("div", "d-head");
    head.append(img(avatarURL(p.look), "avatar big", p.name));
    const names = el("div", "d-names");
    const line = el("div", "d-line");
    line.append(el("strong", "", p.name), pill("idle", p.temp ? "temp" : "team"));
    names.append(line, el("span", "role", roleLabel(p.team)));
    head.append(names);
    const now = el("div", "current completed");
    now.append(img(iconURL("zzz"), "ico"), el("strong", "", "Now"), el("span", "", p.status));
    const stats = el("div", "stats");
    const s1 = el("div", "stat");
    s1.append(el("span", "k", "Done"), el("span", "v", `${p.done} assignments`));
    const s2 = el("div", "stat");
    s2.append(el("span", "k", "Team"), el("span", "v", p.team));
    stats.append(s1, s2);
    const secs = sections(this.detail, 5);
    swap(secs[0], [head, now, stats, el("div", "muted hint-p", "Gets the next matching assignment from the boss.")]);
    for (const sec of secs.slice(1)) swap(sec, []);
  }

  private renderTeam(name: string) {
    const secs = sections(this.detail, 5);
    const t = this.state.team.find((x) => x.name === name);
    if (!t) {
      swap(secs[0], [el("div", "hint", "That agent is no longer configured.")]);
      for (const sec of secs.slice(1)) swap(sec, []);
      return;
    }
    const head = el("div", "d-head");
    head.append(img(avatarURL(lookOf(name, name)), "avatar big", name));
    const names = el("div", "d-names");
    const line = el("div", "d-line");
    line.append(el("strong", "", name), pill("idle", "ready"));
    names.append(line, el("span", "role", `${roleLabel(name)} · ${t.mode ?? "agent"}`));
    head.append(names);
    const parts: HTMLElement[] = [head];
    if (t.description) parts.push(el("div", "muted-inline", t.description));
    parts.push(el("div", "muted", "No session yet. Send an order to start one."));
    const composer = this.composer({ agent: name });
    if (composer) parts.push(composer);
    else parts.push(el("div", "muted-inline", `Controls off: ${this.cb.caps().reason ?? "not available"}`));
    swap(secs[0], parts);
    for (const sec of secs.slice(1)) swap(sec, []);
  }

  /** textarea + send button for an active session or a configured agent */
  private composer(target: { sessionID?: string; agent?: string }, opts: { stopAndSend?: boolean } = {}): HTMLElement | undefined {
    if (!this.cb.caps().control) return;
    const key = target.sessionID ?? `agent:${target.agent}`;
    const wrap = el("div", "composer");
    wrap.dataset.sessionId = target.sessionID ?? "";
    wrap.dataset.agent = target.agent ?? "";
    const ta = el("textarea", "order");
    ta.rows = 2;
    ta.placeholder = target.agent ? `Order ${target.agent}…` : "Send a follow-up…";
    ta.setAttribute("aria-label", target.agent ? `Order for ${target.agent}` : "Follow-up message");
    ta.value = this.drafts.get(key) ?? "";
    ta.oninput = () => this.drafts.set(key, ta.value);
    const send = el("button", "btn ok", "Send order");
    send.setAttribute("type", "button");
    const submit = () => {
      const text = ta.value.trim();
      if (!text) {
        ta.focus();
        return;
      }
      send.disabled = true;
      this.drafts.delete(key);
      this.run(
        key,
        {
          action: "prompt",
          ...(target.sessionID ? { sessionID: target.sessionID } : { agent: target.agent }),
          text,
        },
        "order sent",
      );
    };
    ta.onkeydown = (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        submit();
      }
    };
    send.onclick = submit;
    const row = el("div", "ask-btns");
    row.append(send);
    if (opts.stopAndSend && target.sessionID) {
      const stop = el("button", "btn no", "Stop & send");
      stop.setAttribute("type", "button");
      stop.title = "Interrupt the current run, then send this order";
      stop.onclick = () => {
        const text = ta.value.trim();
        if (!text) {
          ta.focus();
          return;
        }
        const sessionID = target.sessionID!;
        this.actions.set(key, { text: "stopping…" });
        this.cb.touch?.();
        this.cb
          .control({ action: "interrupt", sessionID })
          .catch(() => undefined) // the run may already be over; sending still makes sense
          .then(() => this.cb.control({ action: "prompt", sessionID, text }))
          .then(() => {
            this.drafts.delete(key);
            this.actions.set(key, { text: "stopped · order sent" });
          })
          .catch((err) => this.actions.set(key, { text: `Error: ${String(err).slice(0, 120)}`, error: true }))
          .finally(() => this.cb.touch?.());
      };
      row.append(stop);
    }
    wrap.append(ta, row);
    const fb = this.actions.get(key);
    if (fb) {
      const note = el("div", fb.error ? "fb err" : "fb", fb.text);
      note.setAttribute("role", "status");
      wrap.append(note);
    }
    return wrap;
  }

  private renderDetail(a?: Agent) {
    if (!a) {
      const hint = el("div", "hint");
      hint.append(img(iconURL("magnifier"), "ico"), document.createTextNode("Click a person, a desk or a row for details."));
      const secs = sections(this.detail, 5);
      swap(secs[0], [hint]);
      for (const sec of secs.slice(1)) swap(sec, []);
      return;
    }
    const worker = this.cb.personInfo(a.id);
    const history = this.state.history.get(a.id);
    const archived = history?.archived || !this.state.agents.has(a.id);
    const head = el("div", "d-head");
    head.append(img(avatarURL(worker?.look ?? lookOf(a.name, a.id)), "avatar big", a.name));
    const names = el("div", "d-names");
    const line = el("div", "d-line");
    line.append(el("strong", "", worker?.name ?? a.name), pill(statusKey(a)));
    names.append(line, el("span", "role", `${roleLabel(a.name)} · agent "${a.name}"`));
    head.append(names);
    const [secHead, secAsk, secInfo, secTalk, secFeed] = sections(this.detail, 5);
    const headParts: HTMLElement[] = [head];
    if (archived) headParts.push(el("div", "muted-inline", `Archived · ${a.outcome ?? "completed"} · read-only`));
    if (a.failure) headParts.push(el("div", "fb err", a.failure.message));
    if (a.title) headParts.push(el("div", "d-title", a.title));
    if (!archived && this.cb.caps().control) headParts.push(this.sessionActions(a));
    if (worker && worker.status && a.status !== "busy") headParts.push(el("div", "muted-inline", worker.status));
    swap(secHead, headParts);

    const askParts: HTMLElement[] = [];
    if (!archived && a.ask) askParts.push(this.askBox(a));
    if (!archived && a.queue?.length) askParts.push(this.queueBox(a));
    const ctl = archived ? undefined : this.controls(a);
    if (ctl) askParts.push(ctl);
    const order = archived ? undefined : this.composer({ sessionID: a.id }, { stopAndSend: a.status === "busy" || a.status === "retry" || a.waiting });
    if (order) askParts.push(order);
    swap(secAsk, askParts);

    const parts: HTMLElement[] = [];

    const stats = el("div", "stats");
    const stat = (k: string, v: string) => {
      const s = el("div", "stat");
      s.append(el("span", "k", k), el("span", "v", v));
      stats.append(s);
    };
    stat("Tokens", fmtTokens(a.tokens));
    stat("Cost", a.cost ? "$" + a.cost.toFixed(4) : "–");
    stat("Model", a.model ?? "–");
    if (history) {
      const totals = activityTotals(history.intervals, this.state.observedNow() - 2 * 60 * 60_000, this.state.observedNow());
      stat("Working · retained", duration(totals.working));
      stat("Waiting · retained", duration(totals.waiting));
    }
    parts.push(stats);
    if (history) parts.push(el("div", "muted-inline", `${history.truncated ? "Earlier history truncated. " : ""}Observed since ${new Date(history.firstObservedAt).toLocaleTimeString()}. Earlier activity unavailable.`));

    if (a.tool) {
      const cur = el("div", "current " + a.tool.state);
      cur.append(img(iconURL(a.tool.state === "error" ? "alert" : toolIcon(a.tool.name)), "ico"), el("strong", "", a.tool.name), el("span", "", a.tool.title));
      parts.push(cur);
    }

    if (a.files.length) {
      const box = el("div", "files");
      box.append(el("h4", "", `Paper stack · ${a.edits} edits`));
      for (const f of [...a.files].reverse()) {
        const row = el("div", "file");
        const parts2 = f.split(/[\\/]/);
        row.append(img(iconURL("paper"), "ico"), el("span", "fname", parts2.pop() ?? f), el("span", "fdir", parts2.slice(-2).join("/")));
        row.title = f;
        box.append(row);
      }
      parts.push(box);
    }

    if (a.todos.length) {
      const done = a.todos.filter((t) => t.status === "completed").length;
      const box = el("div", "todos");
      box.append(el("h4", "", `Todos ${done}/${a.todos.length}`));
      const bar = el("div", "bar");
      const fill = el("span");
      fill.style.width = `${Math.round((100 * done) / a.todos.length)}%`;
      bar.append(fill);
      box.append(bar);
      for (const t of a.todos) {
        const mark = t.status === "completed" ? "✔" : t.status === "in_progress" ? "▶" : t.status === "cancelled" ? "✕" : "·";
        const row = el("div", "todo " + t.status);
        row.append(el("span", "mark", mark), el("span", "", t.content));
        box.append(row);
      }
      parts.push(box);
    }

    swap(secInfo, parts);

    const feed = this.state.feeds.get(a.id) ?? history?.agent.feed ?? [];
    const fb = el("div", "feed");
    fb.append(el("h4", "", "Activity"));
    for (const f of feed.slice(-120).reverse()) {
      const row = el("div", "f " + f.kind);
      row.append(el("span", "t", fmtAge(this.state.age(f.ts))), img(iconURL(feedIcon(f)), "ico"), el("span", "x", f.text));
      fb.append(row);
    }
    if (!feed.length) fb.append(el("div", "muted", "nothing yet"));
    swap(secFeed, [fb]);

    // full conversation (lazily fetched, so the live snapshot stays small)
    const previous = secTalk.dataset.session === a.id ? this.scrollState(secTalk) : undefined;
    const view = this.cb.transcript(a.id, a.txRev);
    swap(secTalk, [this.conversation(a, view)]);
    secTalk.dataset.session = a.id;
    this.restoreScroll(secTalk, previous);
  }

  private scrollState(sec: HTMLElement): { top: number; stick: boolean } | undefined {
    const list = (sec as any).querySelector?.(".tx-list") as HTMLElement | undefined;
    if (!list) return;
    return { top: list.scrollTop, stick: list.scrollTop + list.clientHeight >= list.scrollHeight - 32 };
  }

  private restoreScroll(sec: HTMLElement, state?: { top: number; stick: boolean }) {
    if (!state) return;
    const list = (sec as any).querySelector?.(".tx-list") as HTMLElement | undefined;
    if (!list) return;
    if (state.stick) list.scrollTop = list.scrollHeight;
    else list.scrollTop = state.top;
  }

  /** Full text of every message, not the 90-character snippet. */
  private conversation(a: Agent, view: TranscriptView | undefined): HTMLElement {
    const box = el("div", "talk");
    const visible = (view?.entries ?? []).filter((t) => t.kind === "text");
    const head = el("div", "talk-head");
    head.append(el("h4", "", "Conversation"), el("span", "muted-inline", visible.length ? `${visible.length} messages` : ""));
    box.append(head);
    if (view?.truncated) box.append(el("div", "muted-inline", "Earlier messages were dropped to keep memory bounded."));
    if (!visible.length) {
      box.append(el("div", "muted", view ? "No messages yet." : "Loading conversation…"));
      return box;
    }
    const lastAnswer = visible.map((t) => t.role).lastIndexOf("assistant");
    const list = el("div", "tx-list");
    list.setAttribute("tabindex", "0");
    list.setAttribute("aria-label", "Conversation");
    visible.forEach((t, i) => {
      const row = el("div", "tx " + t.role + (t.done ? "" : " streaming") + (i === lastAnswer ? " final" : ""));
      const who = el("span", "who", t.role === "user" ? "You" : this.cb.workerName(a.id) ?? a.name);
      const meta = el("div", "tx-meta");
      meta.append(who, el("span", "when", new Date(t.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })));
      if (i === lastAnswer) meta.append(el("span", "tag", t.done ? "final" : "streaming"));
      row.append(meta, el("div", "tx-text", t.text));
      list.append(row);
    });
    box.append(list);
    return box;
  }

  private sessionActions(a: Agent): HTMLElement {
    const row = el("div", "session-actions");
    if (this.renaming === a.id) {
      const input = el("input", "rename");
      input.value = this.renameDraft;
      input.setAttribute("aria-label", "Session title");
      input.oninput = () => (this.renameDraft = input.value);
      const save = el("button", "btn ok", "Save");
      save.setAttribute("type", "button");
      save.onclick = () => {
        const title = input.value.trim();
        if (!title) {
          input.focus();
          return;
        }
        this.renaming = undefined;
        this.run(a.id, { action: "session", sessionID: a.id, op: "rename", title }, "renamed");
      };
      const cancel = el("button", "btn", "Cancel");
      cancel.setAttribute("type", "button");
      cancel.onclick = () => {
        this.renaming = undefined;
        this.cb.touch?.();
      };
      row.append(input, save, cancel);
      return row;
    }
    const rename = el("button", "btn", "Rename");
    rename.setAttribute("type", "button");
    rename.onclick = () => {
      this.renaming = a.id;
      this.renameDraft = a.title ?? "";
      this.cb.touch?.();
    };
    const armed = (this.deleteArmed.get(a.id) ?? 0) > Date.now();
    const remove = el("button", "btn no", armed ? "Really delete?" : "Delete");
    remove.setAttribute("type", "button");
    remove.onclick = () => {
      if (!armed) {
        this.deleteArmed.set(a.id, Date.now() + 3000);
        this.cb.touch?.();
        return;
      }
      this.deleteArmed.delete(a.id);
      this.run(a.id, { action: "session", sessionID: a.id, op: "delete" }, "deleted");
    };
    row.append(rename, remove);
    return row;
  }

  private queueBox(a: Agent): HTMLElement {
    const box = el("div", "queue");
    const head = el("div", "queue-head");
    head.append(el("h4", "", "Queued orders"), el("span", "muted-inline", String(a.queue!.length)));
    box.append(head);
    for (const q of a.queue!) {
      const row = el("div", "q-row");
      const meta = el("div", "q-meta");
      meta.append(el("span", "q-when", fmtAge(this.state.age(q.at))), el("span", "q-delivery", q.delivery ?? "queued"));
      row.append(meta, el("div", "q-text", q.text));
      box.append(row);
    }
    return box;
  }

  private askBox(a: Agent): HTMLElement {
    const ask = a.ask!;
    const box = el("div", "ask " + ask.kind);
    // swap compares markup: include identities captured by the button handlers.
    box.dataset.sessionId = a.id;
    box.dataset.requestId = ask.id ?? "";
    const h = el("div", "ask-head");
    h.append(img(iconURL("question"), "ico"), el("strong", "", ask.kind === "permission" ? "Approval needed" : "Question"));
    box.append(h, el("div", "ask-title", ask.title));
    if (ask.detail) box.append(el("code", "ask-detail", ask.detail));
    if (ask.options?.length) {
      const opts = el("div", "ask-opts");
      for (const o of ask.options) opts.append(el("span", "opt", o));
      box.append(opts);
    }
    const caps = this.cb.caps();
    const feedback = this.actions.get(a.id);
    if (ask.kind === "permission" && ask.id && caps.control) {
      const btns = el("div", "ask-btns");
      const mk = (label: string, decision: "once" | "always" | "reject", cls: string) => {
        const b = el("button", "btn " + cls, label);
        b.onclick = () => this.run(a.id, { action: "permission", sessionID: a.id, requestID: ask.id!, decision }, "reply sent");
        return b;
      };
      btns.append(mk("Allow once", "once", "ok"), mk("Always allow", "always", "ok2"), mk("Reject", "reject", "no"));
      box.append(btns);
    } else if (ask.kind === "question") {
      if (caps.question && ask.id && ask.options?.length) {
        const selected = this.answers.get(a.id + ":" + ask.id) ?? new Set<string>();
        this.answers.set(a.id + ":" + ask.id, selected);
        const btns = el("div", "ask-btns");
        for (const option of ask.options) {
          if (ask.multiple) {
            const b = el("button", "btn opt-btn" + (selected.has(option) ? " sel" : ""), option);
            b.onclick = () => {
              if (selected.has(option)) selected.delete(option);
              else selected.add(option);
              this.cb.touch?.();
            };
            btns.append(b);
          } else {
            const b = el("button", "btn ok", option);
            b.onclick = () => this.run(a.id, { action: "question", sessionID: a.id, requestID: ask.id!, answers: [[option]] }, "answer sent");
            btns.append(b);
          }
        }
        if (ask.multiple) {
          const send = el("button", "btn ok2", "Send answers");
          send.onclick = () => this.run(a.id, { action: "question", sessionID: a.id, requestID: ask.id!, answers: [[...selected]] }, "answer sent");
          btns.append(send);
        }
        const reject = el("button", "btn no", "Reject");
        reject.onclick = () => this.run(a.id, { action: "question", sessionID: a.id, requestID: ask.id!, decision: "reject" }, "rejected");
        btns.append(reject);
        box.append(btns);
      } else {
        // no question API on this host: make the options easy to copy into the terminal
        const row = el("div", "ask-opts");
        for (const option of ask.options ?? []) {
          const b = el("button", "chip copy", option);
          b.title = "Copy this answer";
          b.onclick = () => {
            void copyText(option).then((ok) => {
              this.actions.set(a.id, { text: ok ? "answer copied" : "copy failed", error: !ok });
              this.cb.touch?.();
            });
          };
          row.append(b);
        }
        if (row.children.length) box.append(row);
        box.append(el("div", "muted-inline", "This opencode version has no question API. Copy an option and answer in the terminal."));
      }
    } else if (!caps.control) {
      box.append(el("div", "muted-inline", `Controls off: ${caps.reason ?? "not available"}`));
    }
    if (feedback) {
      const note = el("div", feedback.error ? "fb err" : "fb", feedback.text);
      note.setAttribute("role", "status");
      box.append(note);
    }
    return box;
  }

  private controls(a: Agent): HTMLElement | undefined {
    const caps = this.cb.caps();
    if (!caps.control || !(a.status === "busy" || a.status === "retry" || a.waiting)) return;
    const armed = (this.actions.get(a.id)?.armedStop ?? 0) > Date.now();
    const wrap = el("div", "ctl");
    wrap.dataset.sessionId = a.id;
    const b = el("button", "btn no" + (armed ? " armed" : ""), armed ? "Really stop?" : "■ Stop");
    b.onclick = () => {
      if (!armed) {
        this.actions.set(a.id, { text: "", armedStop: Date.now() + 3000 });
        this.render(a.roomId, a.id);
        return;
      }
      this.run(a.id, { action: "interrupt", sessionID: a.id }, "stop sent");
    };
    wrap.append(b);
    const fb = this.actions.get(a.id);
    if (fb?.text && !a.ask) {
      const note = el("span", fb.error ? "fb err" : "fb", fb.text);
      note.setAttribute("role", "status");
      wrap.append(note);
    }
    return wrap;
  }

  private run(id: string, req: ControlRequest, okText: string) {
    this.actions.set(id, { text: "sending…" });
    this.cb.touch?.();
    this.cb
      .control(req)
      .then(() => this.actions.set(id, { text: okText }))
      .catch((err) => this.actions.set(id, { text: `Error: ${String(err).slice(0, 120)}`, error: true }))
      .finally(() => this.cb.touch?.());
  }
}
