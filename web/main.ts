import type { Op, Snapshot } from "../src/types.ts";
import { Controls } from "./controls.ts";
import { Panel } from "./panel.ts";
import { Scene } from "./scene.ts";
import { ClientState } from "./state.ts";
import { Transcripts } from "./transcripts.ts";
import { Notices } from "./notifications.ts";
import { Audit } from "./audit.ts";
import { Usage } from "./usage.ts";
import { applyStatic, setLocale, t } from "./i18n.ts";
import { Timeline } from "./timeline.ts";
import { Attention } from "./attention.ts";
import { focusActivity } from "./activity.ts";
import { setAgentStyles } from "./roles.ts";

const store = {
  get(k: string) {
    try {
      return localStorage.getItem("po:" + k) ?? undefined;
    } catch {
      return undefined;
    }
  },
  set(k: string, v: string | undefined) {
    try {
      if (v === undefined) localStorage.removeItem("po:" + k);
      else localStorage.setItem("po:" + k, v);
    } catch {
      /* private mode */
    }
  },
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const params = new URLSearchParams(location.search);
const localeOverride = params.get("lang") ?? undefined;
const state = new ClientState();
const scene = new Scene($<HTMLCanvasElement>("office"), state);
state.onReset = () => {
  setLocale(localeOverride ?? state.locale);
  applyStatic();
  applyNoticeMode();
  applyContrast();
  setAgentStyles(state.roles);
  scene.reset();
};
setLocale(localeOverride ?? "en");
applyStatic();
let contrast = store.get("contrast") === "1";
function applyContrast() {
  document.documentElement.dataset.theme = contrast ? "contrast" : "";
  contrastBtn.textContent = "🎨";
  contrastBtn.title = t(contrast ? "contrastOn" : "contrast");
  contrastBtn.setAttribute("aria-label", t("contrastTitle"));
  contrastBtn.setAttribute("aria-pressed", String(contrast));
  store.set("contrast", contrast ? "1" : "0");
}
const follow = $<HTMLInputElement>("follow");
const showAll = $<HTMLInputElement>("show-all");
const threads = $<HTMLInputElement>("threads");
const timelineToggle = $<HTMLInputElement>("timeline-toggle");
const buildingBtn = $<HTMLButtonElement>("building");
const timelineEl = $<HTMLElement>("timeline");
const conn = $<HTMLElement>("conn");
const searchBox = $<HTMLInputElement>("search");
const filterBox = $<HTMLSelectElement>("filter");
const pinBtn = $<HTMLButtonElement>("pin");
const contrastBtn = $<HTMLButtonElement>("contrast");
contrastBtn.onclick = () => {
  contrast = !contrast;
  applyContrast();
};
applyContrast();
const roleBadge = $<HTMLElement>("role");
const sessionBtn = $<HTMLButtonElement>("session-current");
const sessionMenu = $<HTMLElement>("session-menu");
const sessionSwitch = $<HTMLElement>("session-switch");
const sessionOptions = $<HTMLElement>("session-options");
const optsSlot = $<HTMLElement>("opts-slot");
const opts = document.querySelector<HTMLElement>(".opts")!;
const header = document.querySelector<HTMLElement>("header")!;
const floorBtn = $<HTMLButtonElement>("floor");
const floorLabel = $<HTMLElement>("floor-label");
const mobileQuery = matchMedia("(max-width: 860px)");
const isMobile = () => mobileQuery.matches;
const attentionPanel = $<HTMLDetailsElement>("attention");
attentionPanel.open = !matchMedia("(max-width: 860px)").matches;
$<HTMLButtonElement>("attention-button").onclick = () => {
  closeMenu();
  attentionPanel.open = true;
  attentionPanel.scrollIntoView({ block: "nearest", behavior: "smooth" });
  attentionPanel.querySelector("summary")?.focus();
};

const controls = new Controls(fetch, () => {
  dirty = true;
  roleBadge.hidden = controls.caps.viewer !== true;
});
void controls.refresh();
const transcripts = new Transcripts(fetch, () => (dirty = true));
const auditEl = $<HTMLDetailsElement>("audit");
const audit = new Audit($("audit-list"), $("audit-count"));
const usage = new Usage($("usage-list"), $("usage-total"));
void audit.refresh();
auditEl.ontoggle = () => {
  if (auditEl.open) void audit.refresh();
};
setInterval(() => {
  if (auditEl.open) void audit.refresh();
}, 10_000);

// ---- notifications: browser alerts for approvals/questions/failures, plus a title badge ----
const notifyBtn = $<HTMLButtonElement>("notify");
const canNotify = typeof Notification !== "undefined" && window.isSecureContext;
let audio: AudioContext | undefined;
let noticeMode = Number(store.get("notify") ?? "0") || 0; // 0 off · 1 alerts · 2 alerts + sound

function beep() {
  if (!audio) return;
  try {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = "square";
    osc.frequency.value = 880;
    gain.gain.value = 0.03;
    osc.connect(gain).connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + 0.09);
  } catch {
    // audio is optional
  }
}

const notices = new Notices({
  hidden: () => document.visibilityState === "hidden" || !document.hasFocus(),
  deliver: (title, body, tag) => {
    if (!canNotify) return;
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href;
    const n = new Notification(title, { body, tag, icon });
    n.onclick = () => {
      window.focus();
      n.close();
    };
    if (noticeMode === 2) beep();
  },
  setTitle: (title) => (document.title = title),
});

function applyNoticeMode() {
  notices.enabled = noticeMode > 0 && canNotify && Notification.permission === "granted";
  if (!canNotify) {
    notifyBtn.disabled = true;
    notifyBtn.textContent = t("alertsOff");
    notifyBtn.title = t("alertsNeedSecure");
    return;
  }
  notifyBtn.textContent = noticeMode === 0 ? t("alertsOff") : noticeMode === 2 ? t("alertsSound") : t("alertsOn");
  notifyBtn.title = noticeMode === 0 ? t("alertsOffTitle") : noticeMode === 1 ? t("alertsOnTitle") : t("alertsSoundTitle");
  notifyBtn.setAttribute("aria-pressed", String(notices.enabled));
  store.set("notify", String(noticeMode));
}

notifyBtn.onclick = async () => {
  if (!canNotify) return;
  if (noticeMode === 0) {
    let permission = Notification.permission;
    if (permission === "default") {
      try {
        permission = await Notification.requestPermission();
      } catch {
        permission = "denied";
      }
    }
    if (permission !== "granted") {
      notifyBtn.title = t("alertsBlockedTitle");
      return;
    }
    try {
      audio = audio ?? new AudioContext();
      await audio.resume();
    } catch {
      audio = undefined;
    }
    noticeMode = 1;
  } else if (noticeMode === 1) {
    noticeMode = 2;
  } else {
    noticeMode = 0;
  }
  applyNoticeMode();
  dirty = true;
};
applyNoticeMode();

let roomId = store.get("room");
let selected: string | undefined;
let pinned: string | undefined = store.get("pin");
let rendered = -1;
let dirty = true;

// ?threads=1&timeline=1&follow=0&view=building override the remembered toggles (handy for links)

const bindToggle = (el: HTMLInputElement, key: string, def: boolean, apply: (on: boolean) => void) => {
  el.checked = (params.get(key) ?? store.get(key) ?? (def ? "1" : "0")) === "1";
  apply(el.checked);
  el.onchange = () => {
    store.set(key, el.checked ? "1" : "0");
    apply(el.checked);
    dirty = true;
  };
};
bindToggle(follow, "follow", true, () => {});
bindToggle(threads, "threads", false, (on) => (scene.showThreads = on));
bindToggle(timelineToggle, "timeline", false, (on) => document.body.classList.toggle("with-timeline", on));
showAll.onchange = () => (dirty = true);
searchBox.oninput = () => (dirty = true);
filterBox.value = store.get("filter") ?? "all";
filterBox.onchange = () => {
  store.set("filter", filterBox.value);
  dirty = true;
};
pinBtn.onclick = () => {
  pinned = pinned && pinned === roomId ? undefined : roomId;
  store.set("pin", pinned);
  dirty = true;
};

buildingBtn.onclick = () => {
  closeMenu();
  scene.setMode(scene.mode === "building" ? "office" : "building");
};
floorBtn.onclick = () => scene.setMode(scene.mode === "building" ? "office" : "building");
scene.onModeChange = (mode) => {
  buildingBtn.classList.toggle("active", mode === "building");
  floorBtn.setAttribute("aria-pressed", String(mode === "building"));
};
if (params.get("view") === "building") scene.setMode("building");

function pickRoom(id: string) {
  closeMenu();
  roomId = id;
  store.set("room", id);
  follow.checked = false;
  store.set("follow", "0");
  selected = undefined;
  dirty = true;
}

const select = (key: string | undefined) => {
  selected = key;
  dirty = true;
};

const panel = new Panel(state, {
  selectRoom: pickRoom,
  select,
  control: (req) => controls.send(req).then((result) => { void audit.refresh(); return result; }),
  caps: () => controls.caps,
  workerName: (id) => scene.workerName(id),
  personInfo: (key) => scene.personInfo(key),
  roster: () => scene.roster(),
  search: () => searchBox.value,
  filter: () => (filterBox.value === "waiting" || filterBox.value === "failed" || filterBox.value === "busy" ? filterBox.value : "all"),
  transcript: (id, rev) => transcripts.get(id, rev),
  touch: () => (dirty = true),
});
const focusAgent = (id: string) => focusActivity(state, id, pickRoom, select);
const timeline = new Timeline(timelineEl, state, (id) => scene.workerName(id), focusAgent);
const attention = new Attention(state, $("attention-list"), $("attention-count"), $("connection-warning"), focusAgent, (id) => scene.workerName(id));

scene.onSelect = select;
scene.onPickRoom = pickRoom;

function placeOptions() {
  if (isMobile()) {
    if (opts.parentElement !== sessionOptions) sessionOptions.append(opts);
    sessionOptions.hidden = false;
  } else {
    if (opts.parentElement !== optsSlot) optsSlot.append(opts);
    sessionOptions.hidden = true;
    closeMenu();
  }
}

function canOpenMenu() {
  return isMobile() || panel.visibleRooms(roomId).length > 1;
}

function openMenu() {
  if (!canOpenMenu()) return;
  if (isMobile()) {
    const top = Math.round(header.getBoundingClientRect().bottom + 6);
    sessionMenu.style.setProperty("--menu-top", `${top}px`);
  }
  sessionMenu.hidden = false;
  sessionBtn.setAttribute("aria-expanded", "true");
  sessionMenu.querySelector<HTMLElement>(".session-item")?.focus();
}

function closeMenu() {
  if (sessionMenu.hidden) return;
  const hadFocus = sessionMenu.contains(document.activeElement);
  sessionMenu.hidden = true;
  sessionBtn.setAttribute("aria-expanded", "false");
  if (hadFocus) sessionBtn.focus();
}

function syncSessionButton() {
  const can = canOpenMenu();
  sessionBtn.classList.toggle("no-menu", !can);
  if (can) sessionBtn.setAttribute("aria-haspopup", "menu");
  else sessionBtn.removeAttribute("aria-haspopup");
  if (!can) closeMenu();
}

sessionBtn.onclick = (event) => {
  event.stopPropagation();
  if (!canOpenMenu()) return;
  if (sessionMenu.hidden) openMenu();
  else closeMenu();
};

document.addEventListener("click", (event) => {
  if (!sessionSwitch.contains(event.target as Node)) closeMenu();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !sessionMenu.hidden) {
    event.stopImmediatePropagation();
    closeMenu();
  }
});

sessionMenu.addEventListener("keydown", (event) => {
  const target = event.target as HTMLElement | null;
  if (target?.closest("input, select, textarea, .opts")) return;
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const items = [...sessionMenu.querySelectorAll<HTMLElement>(".session-item")];
  if (!items.length) return;
  const index = items.indexOf(document.activeElement as HTMLElement);
  let next = 0;
  if (event.key === "End") next = items.length - 1;
  else if (event.key === "ArrowDown") next = (index + 1) % items.length;
  else if (event.key === "ArrowUp") next = (index - 1 + items.length) % items.length;
  event.preventDefault();
  items[next].focus();
});

mobileQuery.addEventListener?.("change", () => {
  placeOptions();
  closeMenu();
});
addEventListener("resize", () => {
  if (isMobile()) closeMenu();
});
addEventListener("scroll", () => {
  if (isMobile()) closeMenu();
}, { passive: true });
placeOptions();

// Escape clears the selection unless the user is typing in the composer or a form field.
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !selected || !sessionMenu.hidden) return;
  const target = event.target as HTMLElement | null;
  const typing = target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.isContentEditable);
  if (typing) return;
  select(undefined);
});

/** Pick the room to show: followed = most recently active one, else keep the chosen one if it still exists. */
function chooseRoom() {
  const rooms = panel.visibleRooms(roomId);
  if (pinned && !state.rooms.has(pinned)) {
    pinned = undefined;
    store.set("pin", undefined);
  }
  pinBtn.setAttribute("aria-pressed", String(!!pinned && pinned === roomId));
  pinBtn.textContent = t(pinned && pinned === roomId ? "pinned" : "pin");
  pinBtn.disabled = !roomId;
  if (follow.checked) {
    // a pinned room wins over the "most recently busy" heuristic
    const stay = pinned && state.rooms.has(pinned) ? pinned : roomId && state.rooms.has(roomId) ? roomId : undefined;
    const busy = rooms.find((r) => state.roomBusy(r.id));
    const next = pinned && state.rooms.has(pinned) ? pinned : stay && state.roomBusy(stay) ? stay : busy?.id ?? stay ?? rooms[0]?.id;
    if (next !== roomId) {
      roomId = next;
      selected = undefined;
    }
  } else if (!roomId || !state.rooms.has(roomId)) {
    roomId = rooms[0]?.id;
  }
  scene.setRoom(roomId);
  if (selected && !selected.startsWith("p:") && !selected.startsWith("t:") && !state.hasSelection(selected)) selected = undefined;
  scene.selected = selected && (selected.startsWith("p:") || selected.startsWith("t:") || state.agents.has(selected)) ? selected : undefined;
}

setInterval(() => {
  if (!dirty && rendered === state.version) return;
  chooseRoom();
  document.body.classList.toggle("has-selection", !!selected);
  if (state.loaded) notices.update(state.agents.values(), state.observedNow());
  scene.syncNow();
  panel.render(roomId, selected);
  syncSessionButton();
  const floor = scene.floorInfo();
  floorBtn.hidden = !floor;
  if (floor) {
    floorLabel.textContent = `${t("floorOf", { n: floor.index })} · ${floor.label}`;
    floorBtn.title = t("building");
  }
  attention.render();
  usage.render(state, roomId);
  if (timelineToggle.checked) timeline.render(roomId, selected);
  rendered = state.version;
  dirty = false;
}, 250);
// refresh relative times, breakroom activities and the timeline's "now"
setInterval(() => (dirty = true), 2000);

let streamed = false;

function connect() {
  // quick first paint from a plain request; the stream sends its own snapshot when it connects
  fetch("api/state")
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((snap: Snapshot) => {
      if (streamed) return;
      state.load(snap);
      dirty = true;
    })
    .catch(() => {});
  const es = new EventSource("api/events");
  es.addEventListener("snapshot", (e) => {
    void controls.refresh();
    streamed = true;
    state.load(JSON.parse((e as MessageEvent).data) as Snapshot);
    state.setConnected(true);
    conn.className = "conn ok";
    conn.title = t("connected");
    dirty = true;
  });
  es.addEventListener("ops", (e) => state.apply(JSON.parse((e as MessageEvent).data) as Op[]));
  es.onerror = () => {
    state.setConnected(false);
    dirty = true;
    conn.className = "conn bad";
    conn.title = t("disconnected");
  };
}

connect();
