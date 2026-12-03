import type { Op, Snapshot } from "../src/types.ts";
import { Controls } from "./controls.ts";
import { Panel } from "./panel.ts";
import { Scene } from "./scene.ts";
import { ClientState } from "./state.ts";
import { Transcripts } from "./transcripts.ts";
import { Notices } from "./notifications.ts";
import { Audit } from "./audit.ts";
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

const state = new ClientState();
const scene = new Scene($<HTMLCanvasElement>("office"), state);
state.onReset = () => {
  setAgentStyles(state.roles);
  scene.reset();
};
const follow = $<HTMLInputElement>("follow");
const showAll = $<HTMLInputElement>("show-all");
const threads = $<HTMLInputElement>("threads");
const timelineToggle = $<HTMLInputElement>("timeline-toggle");
const buildingBtn = $<HTMLButtonElement>("building");
const timelineEl = $<HTMLElement>("timeline");
const conn = $<HTMLElement>("conn");
const attentionPanel = $<HTMLDetailsElement>("attention");
attentionPanel.open = !matchMedia("(max-width: 860px)").matches;
$<HTMLButtonElement>("attention-button").onclick = () => {
  attentionPanel.open = true;
  attentionPanel.scrollIntoView({ block: "nearest", behavior: "smooth" });
  attentionPanel.querySelector("summary")?.focus();
};

const controls = new Controls(fetch, () => (dirty = true));
void controls.refresh();
const transcripts = new Transcripts(fetch, () => (dirty = true));
const auditEl = $<HTMLDetailsElement>("audit");
const audit = new Audit($("audit-list"), $("audit-count"));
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
    notifyBtn.textContent = "🔔 Alerts";
    notifyBtn.title = "Notifications need https or localhost";
    return;
  }
  notifyBtn.textContent = noticeMode === 0 ? "🔔 Alerts" : noticeMode === 2 ? "🔔 Alerts ♪" : "🔕 Alerts";
  notifyBtn.title = noticeMode === 0
    ? "Enable browser notifications for approvals, questions and failures"
    : noticeMode === 1
      ? "Notifications on – click to add a sound"
      : "Notifications + sound on – click to turn off";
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
      notifyBtn.title = "The browser blocked notifications for this page";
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
let rendered = -1;
let dirty = true;

// ?threads=1&timeline=1&follow=0&view=building override the remembered toggles (handy for links)
const params = new URLSearchParams(location.search);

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

buildingBtn.onclick = () => scene.setMode(scene.mode === "building" ? "office" : "building");
scene.onModeChange = (mode) => buildingBtn.classList.toggle("active", mode === "building");
if (params.get("view") === "building") scene.setMode("building");

function pickRoom(id: string) {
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
  transcript: (id, rev) => transcripts.get(id, rev),
  touch: () => (dirty = true),
});
const focusAgent = (id: string) => focusActivity(state, id, pickRoom, select);
const timeline = new Timeline(timelineEl, state, (id) => scene.workerName(id), focusAgent);
const attention = new Attention(state, $("attention-list"), $("attention-count"), $("connection-warning"), focusAgent, (id) => scene.workerName(id));

scene.onSelect = select;
scene.onPickRoom = pickRoom;

// Escape clears the selection unless the user is typing in the composer or a form field.
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !selected) return;
  const target = event.target as HTMLElement | null;
  const typing = target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.isContentEditable);
  if (typing) return;
  select(undefined);
});

/** Pick the room to show: followed = most recently active one, else keep the chosen one if it still exists. */
function chooseRoom() {
  const rooms = panel.visibleRooms(roomId);
  if (follow.checked) {
    // stay while the current room is busy, otherwise jump to the most recently active busy room
    const stay = roomId && state.rooms.has(roomId) ? roomId : undefined;
    const busy = rooms.find((r) => state.roomBusy(r.id));
    const next = stay && state.roomBusy(stay) ? stay : busy?.id ?? stay ?? rooms[0]?.id;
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
  attention.render();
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
    conn.title = "connected";
    dirty = true;
  });
  es.addEventListener("ops", (e) => state.apply(JSON.parse((e as MessageEvent).data) as Op[]));
  es.onerror = () => {
    state.setConnected(false);
    dirty = true;
    conn.className = "conn bad";
    conn.title = "disconnected – reconnecting…";
  };
}

connect();
