// DOM side panel + room tabs. Everything goes through textContent (no innerHTML with data).

import type { Agent, Ask, AskQuestion, ControlRequest, FeedEntry, Room } from "../src/types.ts";
import { lookOf, roleOf, STATUS_COLOR } from "./roles.ts";
import { localeTag, t, type MessageKey } from "./i18n.ts";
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

const OUTCOME_KEY: Record<string, MessageKey> = {
  completed: "outcomeCompleted",
  failed: "outcomeFailed",
  interrupted: "outcomeInterrupted",
};

const PILL_KEY: Record<string, MessageKey> = {
  busy: "stateWorking",
  idle: "stateIdle",
  retry: "stateRetrying",
  error: "stateError",
  done: "stateDone",
  waiting: "stateWaiting",
};

function pill(key: string, text?: string) {
  const p = el("span", "pill " + key, text ?? t(PILL_KEY[key] ?? "stateIdle"));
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
  private sessionButton = document.getElementById("session-current")!;
  private sessionList = document.getElementById("session-list")!;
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
  /** composer draft to focus after inserting question answers */
  private focusDraft?: string;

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
    this.renderSessions(roomId);
    this.renderList(roomId, selected);
    if (selected?.startsWith("p:")) this.renderPerson(selected);
    else if (selected?.startsWith("t:")) this.renderTeam(selected.slice(2));
    else this.renderDetail(selected ? this.state.detailAgent(selected) : undefined);
  }

  private renderSessions(current?: string) {
    const rooms = this.visibleRooms(current);
    const active = (current ? this.state.rooms.get(current) : undefined) ?? rooms[0];
    const button = this.sessionButton;
    if (!active) {
      button.replaceChildren(el("span", "s-title", t("noSessions")));
      swap(this.sessionList, [el("div", "muted", t("noSessions"))]);
      return;
    }
    const titleOf = (room: Room) => room.title !== "Session"
      ? room.title
      : new Date(room.createdAt).toLocaleString(localeTag(), { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    const countOf = (room: Room) => this.state.roomAgents(room.id).filter((a) => a.status !== "done").length;
    const dot = (room: Room) => {
      const busy = this.state.roomBusy(room.id);
      const node = el("span", "dot" + (busy ? " busy" : ""));
      node.title = t(busy ? "stateWorking" : "stateIdle");
      return node;
    };

    const chev = el("span", "chev", "▾");
    chev.setAttribute("aria-hidden", "true");
    button.title = `${active.directory}\n${active.title}`;
    button.replaceChildren(
      dot(active),
      el("span", "s-proj", basename(active.directory) || "—"),
      el("span", "s-title", titleOf(active)),
      el("span", "s-count", String(countOf(active))),
      chev,
    );

    const items = rooms.map((room) => {
      const item = el("button", "session-item");
      item.type = "button";
      item.dataset.id = room.id;
      item.setAttribute("role", "menuitemradio");
      item.setAttribute("aria-checked", String(room.id === active.id));
      item.title = `${room.directory}\n${room.title}`;
      item.append(
        dot(room),
        el("span", "s-proj", basename(room.directory) || "—"),
        el("span", "s-title", titleOf(room)),
        el("span", "s-count", String(countOf(room))),
      );
      item.onclick = () => this.cb.selectRoom(room.id);
      return item;
    });
    swap(this.sessionList, items.length ? items : [el("div", "muted", t("noSessions"))]);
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
    head.append(el("span", "", t("assignments")), el("span", "muted-inline", t("activeTotal", { busy, total: agents.length })));
    const pending = agents.filter((a) => a.waiting && a.ask?.kind === "permission" && a.ask.id);
    const nodes: HTMLElement[] = [head];
    if (pending.length && this.cb.caps().control) {
      const armed = this.armedAll > Date.now();
      const batch = el("div", "batch");
      const confirm = pending.length === 1 ? t("approveAllConfirmOne") : t("approveAllConfirmMany", { n: pending.length });
      const b = el("button", "btn ok2", armed ? confirm : t("approveAll", { n: pending.length }));
      b.title = t("approveAllTitle");
      b.onclick = () => {
        if (!armed) {
          this.armedAll = Date.now() + 3000;
          this.cb.touch?.();
          return;
        }
        this.armedAll = 0;
        for (const a of pending) {
          this.run(a.id, { action: "permission", sessionID: a.id, requestID: a.ask!.id!, decision: "once" }, t("approved"));
        }
      };
      batch.append(b);
      nodes.push(batch);
    }
    const filtering = !!this.cb.search().trim() || this.cb.filter() !== "all";
    nodes.push(...(rows.length ? rows : [el("div", "muted", t(filtering ? "noMatches" : "noAssignments"))]));

    const off = this.cb.roster().filter((p) => !p.agentId);
    if (off.length) {
      const h2 = el("div", "list-head");
      h2.append(el("span", "", t("onBreak")), el("span", "muted-inline", String(off.length)));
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
    const idle = this.state.team.filter((member) => !live.has(member.name));
    if (idle.length) {
      const h2 = el("div", "list-head");
      h2.append(el("span", "", t("team")), el("span", "muted-inline", t("ready", { n: idle.length })));
      nodes.push(h2);
      const grid = el("div", "breakroom");
      for (const member of idle) {
        const key = "t:" + member.name;
        const b = el("button", "chip" + (key === selected ? " sel" : ""));
        b.dataset.id = key;
        if (key === selected) b.setAttribute("aria-current", "true");
        b.title = member.description ?? member.name;
        b.append(img(avatarURL(lookOf(member.name, member.name)), "avatar sm", member.name), el("span", "", member.name));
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
    if (a.waiting) sub.append(img(iconURL("question"), "ico"), document.createTextNode(a.ask?.title ?? t("waitingFor")));
    else if (live) sub.append(img(iconURL(toolIcon(a.tool!.name)), "ico"), document.createTextNode(`${a.tool!.name} · ${a.tool!.title}`));
    else if (a.snippet && a.status === "busy") sub.append(img(iconURL(a.snippet.kind === "think" ? "think" : "speech"), "ico"), document.createTextNode(a.snippet.text));
    else sub.append(document.createTextNode(`${fmtTokens(a.tokens)} ${t("tokensInline")}${a.edits ? ` · ${t("edits", { n: a.edits })}` : ""}`));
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
    line.append(el("strong", "", p.name), pill("idle", t(p.temp ? "tempPill" : "teamPill")));
    names.append(line, el("span", "role", roleLabel(p.team)));
    head.append(names);
    const now = el("div", "current completed");
    now.append(img(iconURL("zzz"), "ico"), el("strong", "", t("nowLabel")), el("span", "", p.status));
    const stats = el("div", "stats");
    const s1 = el("div", "stat");
    s1.append(el("span", "k", t("doneLabel")), el("span", "v", t("assignmentsCount", { n: p.done })));
    const s2 = el("div", "stat");
    s2.append(el("span", "k", t("team")), el("span", "v", p.team));
    stats.append(s1, s2);
    const secs = sections(this.detail, 5);
    swap(secs[0], [head, now, stats, el("div", "muted hint-p", t("getsNext"))]);
    for (const sec of secs.slice(1)) swap(sec, []);
  }

  private renderTeam(name: string) {
    const secs = sections(this.detail, 5);
    const member = this.state.team.find((x) => x.name === name);
    if (!member) {
      swap(secs[0], [el("div", "hint", t("agentGone"))]);
      for (const sec of secs.slice(1)) swap(sec, []);
      return;
    }
    const head = el("div", "d-head");
    head.append(img(avatarURL(lookOf(name, name)), "avatar big", name));
    const names = el("div", "d-names");
    const line = el("div", "d-line");
    line.append(el("strong", "", name), pill("idle", t("stateReady")));
    names.append(line, el("span", "role", `${roleLabel(name)} · ${member.mode ?? "agent"}`));
    head.append(names);
    const parts: HTMLElement[] = [head];
    if (member.description) parts.push(el("div", "muted-inline", member.description));
    parts.push(el("div", "muted", t("noSession")));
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
    ta.placeholder = target.agent ? t("orderFor", { name: target.agent }) : t("sendFollowup");
    ta.setAttribute("aria-label", target.agent ? t("orderFor", { name: target.agent }) : t("followupAria"));
    ta.value = this.drafts.get(key) ?? "";
    ta.oninput = () => this.drafts.set(key, ta.value);
    if (this.focusDraft === key) {
      this.focusDraft = undefined;
      if (typeof (ta as HTMLTextAreaElement).focus === "function") ta.focus();
    }
    const send = el("button", "btn ok", t("sendOrder"));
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
        t("orderSent"),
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
      const stop = el("button", "btn no", t("stopAndSend"));
      stop.setAttribute("type", "button");
      stop.title = t("stopAndSendTitle");
      stop.onclick = () => {
        const text = ta.value.trim();
        if (!text) {
          ta.focus();
          return;
        }
        const sessionID = target.sessionID!;
        this.actions.set(key, { text: t("stopping") });
        this.cb.touch?.();
        this.cb
          .control({ action: "interrupt", sessionID })
          .catch(() => undefined) // the run may already be over; sending still makes sense
          .then(() => this.cb.control({ action: "prompt", sessionID, text }))
          .then(() => {
            this.drafts.delete(key);
            this.actions.set(key, { text: t("stoppedSent") });
          })
          .catch((err) => this.actions.set(key, { text: t("errorPrefix", { message: String(err).slice(0, 120) }), error: true }))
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
      hint.append(img(iconURL("magnifier"), "ico"), document.createTextNode(t("hint")));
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
    if (archived) headParts.push(el("div", "muted-inline", t("archived", { outcome: t(OUTCOME_KEY[a.outcome ?? "completed"] ?? "outcomeCompleted") })));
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
    stat(t("tokens"), fmtTokens(a.tokens));
    stat(t("cost"), a.cost ? "$" + a.cost.toFixed(4) : "–");
    stat(t("model"), a.model ?? "–");
    if (history) {
      const totals = activityTotals(history.intervals, this.state.observedNow() - 2 * 60 * 60_000, this.state.observedNow());
      stat(t("workingRetained"), duration(totals.working));
      stat(t("waitingRetained"), duration(totals.waiting));
    }
    parts.push(stats);
    if (history) parts.push(el("div", "muted-inline", `${history.truncated ? t("historyTruncatedItems") : ""}${t("observedSince", { time: new Date(history.firstObservedAt).toLocaleTimeString(localeTag(), { hour: "2-digit", minute: "2-digit" }) })}`));

    if (a.tool) {
      const cur = el("div", "current " + a.tool.state);
      cur.append(img(iconURL(a.tool.state === "error" ? "alert" : toolIcon(a.tool.name)), "ico"), el("strong", "", a.tool.name), el("span", "", a.tool.title));
      parts.push(cur);
    }

    if (a.files.length) {
      const box = el("div", "files");
      box.append(el("h4", "", t("paperStack", { n: a.edits })));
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
      box.append(el("h4", "", t("todosLabel", { done, total: a.todos.length })));
      const bar = el("div", "bar");
      const fill = el("span");
      fill.style.width = `${Math.round((100 * done) / a.todos.length)}%`;
      bar.append(fill);
      box.append(bar);
      for (const todo of a.todos) {
        const mark = todo.status === "completed" ? "✔" : todo.status === "in_progress" ? "▶" : todo.status === "cancelled" ? "✕" : "·";
        const row = el("div", "todo " + todo.status);
        row.append(el("span", "mark", mark), el("span", "", todo.content));
        box.append(row);
      }
      parts.push(box);
    }

    swap(secInfo, parts);

    const feed = this.state.feeds.get(a.id) ?? history?.agent.feed ?? [];
    const fb = el("div", "feed");
    fb.append(el("h4", "", t("activity")));
    for (const f of feed.slice(-120).reverse()) {
      const row = el("div", "f " + f.kind);
      row.append(el("span", "t", fmtAge(this.state.age(f.ts))), img(iconURL(feedIcon(f)), "ico"), el("span", "x", f.text));
      fb.append(row);
    }
    if (!feed.length) fb.append(el("div", "muted", t("nothingYet")));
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
    const visible = (view?.entries ?? []).filter((entry) => entry.kind === "text");
    const head = el("div", "talk-head");
    head.append(el("h4", "", t("conversation")), el("span", "muted-inline", visible.length ? t("messages", { n: visible.length }) : ""));
    box.append(head);
    if (view?.truncated) box.append(el("div", "muted-inline", t("truncatedMessages")));
    if (!visible.length) {
      box.append(el("div", "muted", t(view ? "noMessages" : "loadingConversation")));
      return box;
    }
    const lastAnswer = visible.map((entry) => entry.role).lastIndexOf("assistant");
    const list = el("div", "tx-list");
    list.setAttribute("tabindex", "0");
    list.setAttribute("aria-label", t("conversation"));
    visible.forEach((entry, i) => {
      const row = el("div", "tx " + entry.role + (entry.done ? "" : " streaming") + (i === lastAnswer ? " final" : ""));
      const who = el("span", "who", entry.role === "user" ? t("you") : this.cb.workerName(a.id) ?? a.name);
      const meta = el("div", "tx-meta");
      meta.append(who, el("span", "when", new Date(entry.ts).toLocaleTimeString(localeTag(), { hour: "2-digit", minute: "2-digit" })));
      if (i === lastAnswer) meta.append(el("span", "tag", t(entry.done ? "final" : "streaming")));
      row.append(meta, el("div", "tx-text", entry.text));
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
      input.setAttribute("aria-label", t("sessionTitleAria"));
      input.oninput = () => (this.renameDraft = input.value);
      const save = el("button", "btn ok", t("save"));
      save.setAttribute("type", "button");
      save.onclick = () => {
        const title = input.value.trim();
        if (!title) {
          input.focus();
          return;
        }
        this.renaming = undefined;
        this.run(a.id, { action: "session", sessionID: a.id, op: "rename", title }, t("renamed"));
      };
      const cancel = el("button", "btn", t("cancel"));
      cancel.setAttribute("type", "button");
      cancel.onclick = () => {
        this.renaming = undefined;
        this.cb.touch?.();
      };
      row.append(input, save, cancel);
      return row;
    }
    const rename = el("button", "btn", t("rename"));
    rename.setAttribute("type", "button");
    rename.onclick = () => {
      this.renaming = a.id;
      this.renameDraft = a.title ?? "";
      this.cb.touch?.();
    };
    const armed = (this.deleteArmed.get(a.id) ?? 0) > Date.now();
    const remove = el("button", "btn no", armed ? t("reallyDelete") : t("delete"));
    remove.setAttribute("type", "button");
    remove.onclick = () => {
      if (!armed) {
        this.deleteArmed.set(a.id, Date.now() + 3000);
        this.cb.touch?.();
        return;
      }
      this.deleteArmed.delete(a.id);
      this.run(a.id, { action: "session", sessionID: a.id, op: "delete" }, t("deleted"));
    };
    row.append(rename, remove);
    return row;
  }

  private queueBox(a: Agent): HTMLElement {
    const box = el("div", "queue");
    const head = el("div", "queue-head");
    head.append(el("h4", "", t("queuedOrders")), el("span", "muted-inline", String(a.queue!.length)));
    box.append(head);
    for (const q of a.queue!) {
      const row = el("div", "q-row");
      const meta = el("div", "q-meta");
      meta.append(el("span", "q-when", fmtAge(this.state.age(q.at))), el("span", "q-delivery", q.delivery ?? t("queued")));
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
    h.append(img(iconURL("question"), "ico"), el("strong", "", t(ask.kind === "permission" ? "approvalNeeded" : "question")));
    box.append(h);
    if (ask.kind !== "question") {
      box.append(el("div", "ask-title", ask.title));
      if (ask.detail) box.append(el("code", "ask-detail", ask.detail));
    }
    const caps = this.cb.caps();
    const feedback = this.actions.get(a.id);
    if (ask.kind === "permission" && ask.id && caps.control) {
      const btns = el("div", "ask-btns");
      const mk = (label: string, decision: "once" | "always" | "reject", cls: string) => {
        const b = el("button", "btn " + cls, label);
        b.onclick = () => this.run(a.id, { action: "permission", sessionID: a.id, requestID: ask.id!, decision }, t("replySent"));
        return b;
      };
      btns.append(mk(t("allowOnce"), "once", "ok"), mk(t("alwaysAllow"), "always", "ok2"), mk(t("reject"), "reject", "no"));
      box.append(btns);
    } else if (ask.kind === "question") {
      box.append(this.questionBox(a, ask, caps));
    } else if (!caps.control) {
      box.append(el("div", "muted-inline", t("controlsOff", { reason: caps.reason === "read-only viewer" ? t("readOnlyReason") : (caps.reason ?? t("notAvailable")) })));
    }
    if (feedback) {
      const note = el("div", feedback.error ? "fb err" : "fb", feedback.text);
      note.setAttribute("role", "status");
      box.append(note);
    }
    return box;
  }

  private optionCards(q: AskQuestion, selected: Set<string>): HTMLElement {
    const cards = el("div", "opt-cards");
    for (const option of q.options) {
      const chosen = selected.has(option.label);
      const b = el("button", "opt-card" + (chosen ? " sel" : ""));
      b.setAttribute("type", "button");
      b.setAttribute("aria-pressed", String(chosen));
      b.append(el("span", "opt-label", option.label));
      if (option.description) b.append(el("span", "opt-desc", option.description));
      b.onclick = () => {
        if (q.multiple) {
          if (selected.has(option.label)) selected.delete(option.label);
          else selected.add(option.label);
        } else {
          selected.clear();
          selected.add(option.label);
        }
        this.cb.touch?.();
      };
      cards.append(b);
    }
    return cards;
  }

  private answerText(questions: AskQuestion[], selections: Set<string>[]): string {
    const lines: string[] = [];
    questions.forEach((q, index) => {
      const labels = [...(selections[index] ?? [])];
      if (!labels.length) return;
      lines.push(questions.length > 1 ? `${q.question}: ${labels.join(", ")}` : labels.join(", "));
    });
    return lines.join("\n");
  }

  private questionBox(a: Agent, ask: Ask, caps: { control: boolean; question?: boolean; reason?: string }): HTMLElement {
    const questions: AskQuestion[] = ask.questions?.length
      ? ask.questions
      : ask.options?.length
        ? [{ question: ask.title, options: ask.options.map((label) => ({ label })), multiple: ask.multiple }]
        : [];
    const canReply = caps.question === true && !!ask.id && questions.length > 0;
    const wrap = el("div", "q-list");
    if (!questions.length) wrap.append(el("div", "ask-q-title", ask.title));
    const selections: Set<string>[] = [];

    questions.forEach((q, index) => {
      const key = `${a.id}:${ask.id ?? ""}:${index}`;
      const selected = this.answers.get(key) ?? new Set<string>();
      this.answers.set(key, selected);
      selections.push(selected);
      const section = el("div", "ask-q");
      const meta = el("div", "ask-q-meta");
      if (questions.length > 1) meta.append(el("span", "ask-q-index", t("questionOf", { n: index + 1, total: questions.length })));
      if (q.header) meta.append(el("span", "opt", q.header));
      meta.append(el("span", "muted-inline", t(q.multiple ? "chooseMany" : "chooseOne")));
      section.append(meta, el("div", "ask-q-title", q.question));

      section.append(this.optionCards(q, selected));
      if (q.custom) section.append(el("div", "muted-inline", t("customHint")));
      wrap.append(section);
    });

    if (canReply) {
      const btns = el("div", "ask-btns");
      const send = el("button", "btn ok2", t("sendAnswers"));
      send.setAttribute("type", "button");
      const complete = selections.every((selected) => selected.size > 0);
      send.disabled = !complete;
      if (!complete) send.title = t("answerAll");
      send.onclick = () => {
        if (!selections.every((selected) => selected.size > 0)) return;
        this.run(a.id, {
          action: "question",
          sessionID: a.id,
          requestID: ask.id!,
          answers: selections.map((selected) => [...selected]),
        }, t("answerSent"));
      };
      const reject = el("button", "btn no", t("reject"));
      reject.setAttribute("type", "button");
      reject.onclick = () => this.run(a.id, { action: "question", sessionID: a.id, requestID: ask.id!, decision: "reject" }, t("rejected"));
      btns.append(send, reject);
      wrap.append(btns);
      if (!complete) wrap.append(el("div", "muted-inline", t("answerAll")));
    } else {
      const btns = el("div", "ask-btns");
      const empty = selections.every((selected) => selected.size === 0);
      if (caps.control) {
        const insert = el("button", "btn ok", t("insertIntoMessage"));
        insert.setAttribute("type", "button");
        insert.disabled = empty;
        insert.onclick = () => {
          const text = this.answerText(questions, selections);
          if (!text) return;
          const current = this.drafts.get(a.id) ?? "";
          this.drafts.set(a.id, current.trim() ? current.replace(/\s*$/, "") + "\n" + text : text);
          this.focusDraft = a.id;
          this.actions.set(a.id, { text: t("insertedIntoMessage") });
          this.cb.touch?.();
        };
        btns.append(insert);
      }
      const copy = el("button", "btn", t("copyAnswers"));
      copy.setAttribute("type", "button");
      copy.disabled = empty;
      copy.onclick = () => {
        const text = this.answerText(questions, selections);
        if (!text) return;
        void copyText(text).then((ok) => {
          this.actions.set(a.id, { text: t(ok ? "copiedAnswers" : "copyFailed"), error: !ok });
          this.cb.touch?.();
        });
      };
      btns.append(copy);
      wrap.append(btns);
      wrap.append(el("div", "muted-inline", t("questionFallbackHint")));
    }
    return wrap;
  }

  private controls(a: Agent): HTMLElement | undefined {
    const caps = this.cb.caps();
    if (!caps.control || !(a.status === "busy" || a.status === "retry" || a.waiting)) return;
    const armed = (this.actions.get(a.id)?.armedStop ?? 0) > Date.now();
    const wrap = el("div", "ctl");
    wrap.dataset.sessionId = a.id;
    const b = el("button", "btn no" + (armed ? " armed" : ""), armed ? t("reallyStop") : t("stop"));
    b.onclick = () => {
      if (!armed) {
        this.actions.set(a.id, { text: "", armedStop: Date.now() + 3000 });
        this.render(a.roomId, a.id);
        return;
      }
      this.run(a.id, { action: "interrupt", sessionID: a.id }, t("stopSent"));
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
    this.actions.set(id, { text: t("sending") });
    this.cb.touch?.();
    this.cb
      .control(req)
      .then(() => this.actions.set(id, { text: okText }))
      .catch((err) => this.actions.set(id, { text: t("errorPrefix", { message: String(err).slice(0, 120) }), error: true }))
      .finally(() => this.cb.touch?.());
  }
}
