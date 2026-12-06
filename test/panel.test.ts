import { test } from "node:test";
import assert from "node:assert/strict";
import { Panel } from "../web/panel.ts";
import { ClientState } from "../web/state.ts";
import { Store } from "../src/store.ts";
import type { ControlRequest } from "../src/types.ts";

import { installDOM, descendants } from "./dom.ts";

test("approval buttons follow request/session identity while unchanged buttons retain DOM identity", async (t) => {
  const elements = installDOM(t);
  const store = new Store();
  for (const id of ["a", "b"]) store.apply({ type: "session.created", properties: { info: { id } } });
  const state = new ClientState();
  const requests: ControlRequest[] = [];
  const panel = new Panel(state, {
    selectRoom: () => {}, select: () => {}, control: async (req) => { requests.push(req); },
    caps: () => ({ control: true }), workerName: () => undefined, personInfo: () => undefined, roster: () => [], search: () => "", filter: () => "all" as const, transcript: () => undefined,
  });
  function render(sessionID: string, requestID: string) {
    store.apply({ type: "permission.asked", properties: { sessionID, id: requestID, permission: "bash", patterns: ["npm test"] } });
    state.load(store.snapshot()); panel.render(sessionID, sessionID);
    return elements.get("detail")!.find("Allow once")!;
  }
  const first = render("a", "request-1");
  assert.ok(first);
  assert.equal(render("a", "request-1"), first, "unchanged polling preserves clickable node");
  const second = render("a", "request-2");
  assert.notEqual(second, first, "new request refreshes captured ID despite identical visible text");
  second.onclick!(); await Promise.resolve();
  assert.deepEqual(requests[0], { action: "permission", sessionID: "a", requestID: "request-2", decision: "once" });
  // Switch sessions before feedback is rendered; identical request IDs must not reuse handlers.
  const third = render("b", "request-2"); third.onclick!(); await Promise.resolve();
  assert.deepEqual(requests[1], { action: "permission", sessionID: "b", requestID: "request-2", decision: "once" });
});

test("configured agents are listed before they run, and orders can be sent to them", async (t) => {
  const elements = installDOM(t);
  const store = new Store();
  store.apply({ type: "session.created", properties: { info: { id: "r", title: "Room", time: { created: 1 } } } });
  const state = new ClientState();
  state.load({
    rooms: [{ id: "r", title: "Room", directory: "/work/app", createdAt: 1, updatedAt: 1 }],
    agents: [], now: Date.now(), history: [], historyTruncated: false,
    team: [
      { name: "jefe-oficina", description: "Lead", mode: "primary" },
      { name: "backend-dev", description: "Backend", mode: "subagent" },
    ],
  });
  const requests: ControlRequest[] = [];
  let touched = 0;
  const panel = new Panel(state, {
    selectRoom: () => {}, select: () => {}, control: async (req) => { requests.push(req); },
    caps: () => ({ control: true }), workerName: () => undefined, personInfo: () => undefined, roster: () => [], search: () => "", filter: () => "all" as const, transcript: () => undefined,
    touch: () => { touched++; },
  });
  panel.render("r", undefined);
  assert.ok(elements.get("agents")!.find("jefe-oficina"), "team member without a session is listed");
  assert.ok(elements.get("agents")!.find("backend-dev"));

  panel.render("r", "t:jefe-oficina");
  const detail = elements.get("detail")!;
  const ta = descendants(detail).find((n) => n.tag === "textarea")!;
  assert.ok(ta, "agent detail offers an order composer");
  ta.value = "  Arranca el proyecto  ";
  detail.find("Send order")!.onclick!();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(requests[0], { action: "prompt", agent: "jefe-oficina", text: "Arranca el proyecto" });
  assert.ok(touched > 0, "control feedback triggers a re-render");

  // an active session gets its own composer, without re-creating it
  store.apply({ type: "session.updated", properties: { info: { id: "a", title: "Run" } } });
  store.apply({ type: "session.status", properties: { sessionID: "a", status: { type: "busy" } } });
  state.load(store.snapshot());
  panel.render("r", "a");
  const active = descendants(detail).find((n) => n.tag === "textarea")!;
  active.value = "Sigue";
  detail.find("Send order")!.onclick!();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(requests[1], { action: "prompt", sessionID: "a", text: "Sigue" });
});

test("conversation renders the complete answer, not the 90-character snippet", async (t) => {
  const elements = installDOM(t);
  const store = new Store();
  store.apply({ type: "session.created", properties: { info: { id: "s", title: "Answer" } } });
  store.apply({ type: "session.updated", properties: { info: { id: "s", agent: "jefe-oficina" } } });
  const state = new ClientState();
  state.load(store.snapshot());
  const answer = "La respuesta completa del orquestador. ".repeat(20);
  const panel = new Panel(state, {
    selectRoom: () => {}, select: () => {}, control: async () => {},
    caps: () => ({ control: true }), workerName: () => "Otto", personInfo: () => undefined, roster: () => [], search: () => "", filter: () => "all" as const,
    transcript: () => ({
      truncated: false,
      entries: [
        { id: "p1", ts: Date.now(), role: "user", kind: "text", text: "Pregunta del usuario", done: true },
        { id: "p2", ts: Date.now(), role: "assistant", kind: "text", text: answer, done: true },
      ],
    }),
  });
  panel.render("s", "s");
  const detail = elements.get("detail")!;
  assert.ok(detail.textContent.includes(answer), "full answer is in the DOM");
  assert.ok(detail.textContent.includes("Pregunta del usuario"));
  assert.match(detail.textContent, /Conversation/);
  assert.match(detail.textContent, /final/);
  assert.equal(detail.textContent.includes("…"), false, "nothing is shortened with an ellipsis");
});

test("composer sends with Enter, keeps Shift+Enter for newlines, and labels its controls", async (t) => {
  const elements = installDOM(t);
  const state = new ClientState();
  state.load({
    rooms: [], agents: [], now: Date.now(), history: [], historyTruncated: false,
    team: [{ name: "jefe-oficina", description: "Lead", mode: "primary" }],
  });
  const requests: ControlRequest[] = [];
  const panel = new Panel(state, {
    selectRoom: () => {}, select: () => {}, control: async (req) => { requests.push(req); },
    caps: () => ({ control: true }), workerName: () => undefined, personInfo: () => undefined, roster: () => [], search: () => "", filter: () => "all" as const,
    transcript: () => undefined,
  });
  panel.render(undefined, "t:jefe-oficina");
  const detail = elements.get("detail")!;
  const ta = descendants(detail).find((n) => n.tag === "textarea")!;
  assert.equal(ta.attributes["aria-label"], "Order for jefe-oficina");
  const send = detail.find("Send order")!;
  assert.equal(send.attributes["type"], "button");

  let prevented = 0;
  const key = (shiftKey: boolean) => ({ key: "Enter", shiftKey, preventDefault: () => prevented++ }) as unknown as KeyboardEvent;
  ta.value = "Hola";
  ta.onkeydown!(key(true));
  await Promise.resolve();
  assert.equal(requests.length, 0, "Shift+Enter starts a new line instead of sending");
  ta.onkeydown!(key(false));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(prevented, 1);
  assert.deepEqual(requests[0], { action: "prompt", agent: "jefe-oficina", text: "Hola" });
  assert.equal(send.attributes["type"], "button");
});

test("questions can be answered from the panel when the host supports it", async (t) => {
  const elements = installDOM(t);
  const store = new Store();
  store.apply({ type: "session.created", properties: { info: { id: "s", title: "Question" } } });
  store.apply({ type: "question.asked", properties: { sessionID: "s", id: "q1", questions: [{ question: "Which DB?", header: "DB", options: [{ label: "Postgres" }, { label: "SQLite" }] }] } });
  const state = new ClientState();
  state.load(store.snapshot());
  const requests: ControlRequest[] = [];
  const panel = new Panel(state, {
    selectRoom: () => {}, select: () => {}, control: async (req) => { requests.push(req); },
    caps: () => ({ control: true, question: true }), workerName: () => undefined, personInfo: () => undefined, roster: () => [], search: () => "", filter: () => "all" as const,
    transcript: () => undefined,
  });
  panel.render("s", "s");
  const detail = elements.get("detail")!;
  assert.match(detail.textContent, /Which DB\?/);
  assert.equal((detail.find("Send answers") as any).disabled, true, "send is blocked before choosing");
  detail.find("Postgres")!.onclick!();
  panel.render("s", "s");
  const send = detail.find("Send answers")!;
  assert.equal((send as any).disabled, false);
  send.onclick!();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(requests[0], { action: "question", sessionID: "s", requestID: "q1", answers: [["Postgres"]] });
});

test("multi-select questions collect answers and fall back to copying without the API", async (t) => {
  const elements = installDOM(t);
  const store = new Store();
  store.apply({ type: "session.created", properties: { info: { id: "s" } } });
  store.apply({ type: "question.asked", properties: { sessionID: "s", id: "q2", multiple: true, questions: [{ question: "Pick", header: "Pick", multiple: true, options: [{ label: "A" }, { label: "B" }] }] } });
  const state = new ClientState();
  state.load(store.snapshot());
  const requests: ControlRequest[] = [];
  let touched = 0;
  const panel = new Panel(state, {
    selectRoom: () => {}, select: () => {}, control: async (req) => { requests.push(req); },
    caps: () => ({ control: true, question: true }), workerName: () => undefined, personInfo: () => undefined, roster: () => [], search: () => "", filter: () => "all" as const,
    transcript: () => undefined, touch: () => { touched++; },
  });
  panel.render("s", "s");
  const detail = elements.get("detail")!;
  detail.find("A")!.onclick!();
  detail.find("B")!.onclick!();
  assert.ok(touched >= 2, "toggling redraws the selection");
  panel.render("s", "s");
  detail.find("Send answers")!.onclick!();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(requests[0], { action: "question", sessionID: "s", requestID: "q2", answers: [["A", "B"]] });

  // a host without question.reply offers copy actions instead of a send button
  const state2 = new ClientState();
  state2.load(store.snapshot());
  const fallback = new Panel(state2, {
    selectRoom: () => {}, select: () => {}, control: async () => { assert.fail("no question control"); },
    caps: () => ({ control: true, question: false }), workerName: () => undefined, personInfo: () => undefined, roster: () => [], search: () => "", filter: () => "all" as const,
    transcript: () => undefined,
  });
  fallback.render("s", "s");
  const detail2 = elements.get("detail")!;
  assert.equal(detail2.find("Send answers"), undefined);
  assert.match(detail2.textContent, /no question API/);
  const card = (text: string) => descendants(detail2).find((n) => n.tag === "button" && n.className.includes("opt-card") && n.textContent.startsWith(text));
  card("A")!.onclick!();
  card("B")!.onclick!();
  fallback.render("s", "s");
  detail2.find("Insert into message")!.onclick!();
  fallback.render("s", "s");
  const ta = descendants(detail2).find((n) => n.tag === "textarea") as any;
  assert.equal(ta.value, "A, B", "the selection is appended to the message draft");
});

test("queued orders are listed and Stop & send interrupts before prompting", async (t) => {
  const elements = installDOM(t);
  const store = new Store();
  store.apply({ type: "session.created", properties: { info: { id: "s", title: "Busy" } } });
  store.apply({ type: "session.status", properties: { sessionID: "s", status: { type: "busy" } } });
  store.apply({ type: "session.inbox", properties: { sessionID: "s", id: "i1", text: "Primera orden en cola", delivery: "steer", state: "enqueued" } });
  const state = new ClientState();
  state.load(store.snapshot());
  const requests: ControlRequest[] = [];
  const panel = new Panel(state, {
    selectRoom: () => {}, select: () => {}, control: async (req) => { requests.push(req); },
    caps: () => ({ control: true }), workerName: () => undefined, personInfo: () => undefined, roster: () => [], search: () => "", filter: () => "all" as const,
    transcript: () => undefined,
  });
  panel.render("s", "s");
  const detail = elements.get("detail")!;
  assert.match(detail.textContent, /Queued orders/);
  assert.match(detail.textContent, /Primera orden en cola/);
  const ta = descendants(detail).find((n) => n.tag === "textarea")!;
  ta.value = "Cambia de rumbo";
  detail.find("Stop & send")!.onclick!();
  for (let i = 0; i < 6; i++) await Promise.resolve();
  assert.deepEqual(requests, [
    { action: "interrupt", sessionID: "s" },
    { action: "prompt", sessionID: "s", text: "Cambia de rumbo" },
  ]);
  panel.render("s", "s");
  assert.match(elements.get("detail")!.textContent, /stopped · order sent/);
});

test("batch approvals require a second click and answer every pending permission", async (t) => {
  const elements = installDOM(t);
  const store = new Store();
  store.apply({ type: "session.created", properties: { info: { id: "r", title: "Room" } } });
  for (const id of ["a", "b"]) {
    store.apply({ type: "session.created", properties: { info: { id, parentID: "r", agent: "backend-dev" } } });
    store.apply({ type: "permission.asked", properties: { sessionID: id, id: "p-" + id, permission: "bash", patterns: ["npm test"] } });
  }
  const state = new ClientState();
  state.load(store.snapshot());
  const requests: ControlRequest[] = [];
  const panel = new Panel(state, {
    selectRoom: () => {}, select: () => {}, control: async (req) => { requests.push(req); },
    caps: () => ({ control: true }), workerName: () => undefined, personInfo: () => undefined, roster: () => [], search: () => "", filter: () => "all" as const,
    transcript: () => undefined,
  });
  panel.render("r", undefined);
  elements.get("agents")!.find("Approve all (2)")!.onclick!();
  assert.equal(requests.length, 0, "the first click only arms the batch");
  panel.render("r", undefined);
  elements.get("agents")!.find("Approve 2 requests?")!.onclick!();
  for (let i = 0; i < 6; i++) await Promise.resolve();
  assert.deepEqual(requests, [
    { action: "permission", sessionID: "a", requestID: "p-a", decision: "once" },
    { action: "permission", sessionID: "b", requestID: "p-b", decision: "once" },
  ]);
});

test("search and status filters narrow agents and rooms", async (t) => {
  const elements = installDOM(t);
  const store = new Store();
  store.apply({ type: "session.created", properties: { info: { id: "r", title: "Sprint", directory: "/home/dev/app" } } });
  for (const [id, agent] of [["a", "backend-dev"], ["b", "frontend-dev"]] as const) {
    store.apply({ type: "session.created", properties: { info: { id, parentID: "r", agent, title: agent } } });
    store.apply({ type: "session.status", properties: { sessionID: id, status: { type: "busy" } } });
  }
  store.apply({ type: "permission.asked", properties: { sessionID: "a", id: "p", permission: "bash" } });
  const state = new ClientState();
  state.load(store.snapshot());
  let query = "";
  let mode: "all" | "waiting" | "failed" | "busy" = "all";
  const panel = new Panel(state, {
    selectRoom: () => {}, select: () => {}, control: async () => {},
    caps: () => ({ control: true }), workerName: () => undefined, personInfo: () => undefined, roster: () => [],
    search: () => query, filter: () => mode, transcript: () => undefined,
  });

  panel.render("r", undefined);
  assert.match(elements.get("agents")!.textContent, /backend-dev/);
  assert.match(elements.get("agents")!.textContent, /frontend-dev/);

  query = "backend";
  panel.render("r", undefined);
  assert.match(elements.get("agents")!.textContent, /backend-dev/);
  assert.doesNotMatch(elements.get("agents")!.textContent, /frontend-dev/);
  assert.equal(panel.visibleRooms("r").length, 1);

  query = "";
  mode = "waiting";
  panel.render("r", undefined);
  assert.match(elements.get("agents")!.textContent, /backend-dev/);
  assert.doesNotMatch(elements.get("agents")!.textContent, /frontend-dev/);

  mode = "failed";
  panel.render("r", undefined);
  assert.match(elements.get("agents")!.textContent, /No matching assignments/);
  assert.equal(panel.visibleRooms("r").length, 0);
});

test("all questions and descriptions render once, and answers are sent in order", async (t) => {
  const elements = installDOM(t);
  const store = new Store();
  store.apply({ type: "session.created", properties: { info: { id: "s", title: "Questions" } } });
  store.apply({
    type: "question.asked",
    properties: {
      sessionID: "s",
      id: "q3",
      questions: [
        { question: "¿Qué base de datos?", header: "DB", options: [{ label: "Postgres", description: "Relacional" }, { label: "SQLite", description: "Local" }] },
        { question: "¿Qué framework?", header: "Framework", options: [{ label: "Next.js", description: "SSR" }, { label: "Vite", description: "SPA" }] },
      ],
    },
  });
  const state = new ClientState();
  state.load(store.snapshot());
  const requests: ControlRequest[] = [];
  const panel = new Panel(state, {
    selectRoom: () => {}, select: () => {}, control: async (req) => { requests.push(req); },
    caps: () => ({ control: true, question: true }), workerName: () => undefined, personInfo: () => undefined, roster: () => [], search: () => "", filter: () => "all" as const,
    transcript: () => undefined,
  });
  panel.render("s", "s");
  const detail = elements.get("detail")!;
  assert.match(detail.textContent, /¿Qué base de datos\?/);
  assert.match(detail.textContent, /¿Qué framework\?/);
  for (const description of ["Relacional", "Local", "SSR", "SPA"]) assert.match(detail.textContent, new RegExp(description));
  assert.equal((detail.textContent.match(/Postgres/g) || []).length, 1, "each option is rendered once");
  assert.equal((detail.textContent.match(/Next\.js/g) || []).length, 1);
  assert.equal((detail.find("Send answers") as any).disabled, true);

  const card = (text: string) => descendants(detail).find((n) => n.tag === "button" && n.className.includes("opt-card") && n.textContent.startsWith(text));
  card("Postgres")!.onclick!();
  card("Next.js")!.onclick!();
  panel.render("s", "s");
  const send = detail.find("Send answers")!;
  assert.equal((send as any).disabled, false);
  send.onclick!();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(requests[0], { action: "question", sessionID: "s", requestID: "q3", answers: [["Postgres"], ["Next.js"]] });
});

test("without a question API, selections are inserted per question into the message", async (t) => {
  const elements = installDOM(t);
  const store = new Store();
  store.apply({ type: "session.created", properties: { info: { id: "s", title: "Questions" } } });
  store.apply({
    type: "question.asked",
    properties: {
      sessionID: "s",
      id: "q4",
      questions: [
        { question: "¿Qué base de datos?", header: "DB", options: [{ label: "Postgres", description: "Relacional" }, { label: "SQLite", description: "Local" }] },
        { question: "¿Qué framework?", header: "FW", options: [{ label: "Next.js", description: "SSR" }, { label: "Vite", description: "SPA" }] },
      ],
    },
  });
  const state = new ClientState();
  state.load(store.snapshot());
  const panel = new Panel(state, {
    selectRoom: () => {}, select: () => {}, control: async () => { assert.fail("no question control"); },
    caps: () => ({ control: true, question: false }), workerName: () => undefined, personInfo: () => undefined, roster: () => [], search: () => "", filter: () => "all" as const,
    transcript: () => undefined,
  });
  panel.render("s", "s");
  const detail = elements.get("detail")!;
  const card = (text: string) => descendants(detail).find((n) => n.tag === "button" && n.className.includes("opt-card") && n.textContent.startsWith(text));
  card("Postgres")!.onclick!();
  card("Next.js")!.onclick!();
  panel.render("s", "s");
  detail.find("Insert into message")!.onclick!();
  panel.render("s", "s");
  const ta = descendants(detail).find((n) => n.tag === "textarea") as any;
  assert.equal(ta.value, "¿Qué base de datos?: Postgres\n¿Qué framework?: Next.js");
});

test("the session switcher shows the current session and lists the others", async (t) => {
  const elements = installDOM(t);
  const now = Date.now();
  const state = new ClientState();
  state.load({
    rooms: [
      { id: "r1", title: "First room", directory: "/work/a", createdAt: now, updatedAt: now },
      { id: "r2", title: "Second room", directory: "/work/b", createdAt: now, updatedAt: now },
    ],
    agents: [], now, history: [], historyTruncated: false,
  });
  state.agents.set("busy", {
    id: "busy", roomId: "r1", name: "build", title: "", status: "busy", waiting: false,
    files: [], edits: 0, todos: [], tokens: 0, cost: 0, createdAt: now, updatedAt: now, lastActivityAt: now,
  });
  let picked: string | undefined;
  const panel = new Panel(state, {
    selectRoom: (id) => { picked = id; }, select: () => {}, control: async () => {},
    caps: () => ({ control: true }), workerName: () => undefined, personInfo: () => undefined, roster: () => [], search: () => "", filter: () => "all" as const,
    transcript: () => undefined,
  });
  panel.render("r1", undefined);
  const current = elements.get("session-current")!;
  assert.match(current.textContent, /First room/);
  assert.doesNotMatch(current.textContent, /Second room/);
  assert.ok(descendants(current).some((node) => node.className.includes("dot") && node.className.includes("busy")), "current session shows the working square");
  const list = elements.get("session-list")!;
  assert.equal(list.children.length, 2);
  const first = list.children.find((node) => node.textContent.includes("First room"))!;
  assert.ok(descendants(first).some((node) => node.className.includes("dot") && node.className.includes("busy")), "busy session is marked in the menu");
  const second = list.children.find((node) => node.textContent.includes("Second room"))!;
  assert.ok(second);
  second.onclick!();
  assert.equal(picked, "r2");
});
