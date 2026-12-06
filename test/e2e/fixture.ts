// Deterministic server for the Playwright suite: one room, three agents, a queue,
// a pending approval pair, an error and a finished conversation.
import { HTML, JS } from "../../src/assets.generated.ts";
import { Hub } from "../../src/server.ts";
import { Store } from "../../src/store.ts";

const port = Number(process.env.E2E_PORT ?? 4798);
const hub = new Hub(new Store(), {
  port,
  host: "127.0.0.1",
  token: "ctl",
  viewerToken: "view",
  html: HTML,
  js: JS,
});
const events = (type: string, properties: unknown) => hub.ingest({ type, properties });
const now = Date.now();
const session = (id: string, title: string, agent?: string, parentID?: string) => {
  events("session.created", { info: { id, title, parentID, directory: "/home/e2e/app", time: { created: now, updated: now } } });
  if (agent) events("session.updated", { info: { id, agent } });
};
let reply = 0;

hub.setController(async (req) => {
  if (req.action === "permission") {
    events("permission.replied", { sessionID: req.sessionID, requestID: req.requestID });
  } else if (req.action === "question") {
    events("question.replied", { sessionID: req.sessionID, requestID: req.requestID });
  } else if (req.action === "interrupt") {
    events("session.error", { sessionID: req.sessionID, error: { name: "MessageAbortedError" } });
    events("session.idle", { sessionID: req.sessionID });
  } else if (req.action === "prompt") {
    let sid = req.sessionID;
    if (!sid) {
      sid = "ses_new_" + ++reply;
      session(sid, req.text.slice(0, 40), req.agent ?? "jefe-oficina");
    }
    const mid = "msg_" + ++reply;
    events("message.updated", { info: { id: mid, sessionID: sid, role: "user" } });
    events("message.part.updated", { part: { id: "p_" + mid, sessionID: sid, messageID: mid, type: "text", text: req.text, time: { start: 1, end: 2 } } });
    events("message.updated", { info: { id: "m_" + mid, sessionID: sid, role: "assistant" } });
    events("message.part.updated", { part: { id: "a_" + mid, sessionID: sid, messageID: "m_" + mid, type: "text", text: "Respuesta a: " + req.text, time: { start: 1, end: 2 } } });
    events("session.idle", { sessionID: sid });
  } else if (req.action === "session") {
    if (req.op === "delete") events("session.deleted", { info: { id: req.sessionID } });
    else events("session.updated", { info: { id: req.sessionID, title: req.title } });
  }
});

session("ses_room", "Sprint E2E", "jefe-oficina");
session("ses_room2", "Second room", "jefe-oficina");
events("session.status", { sessionID: "ses_room2", status: { type: "idle" } });
events("session.status", { sessionID: "ses_room", status: { type: "busy" } });
events("session.inbox", { sessionID: "ses_room", id: "i1", text: "Orden en cola E2E", delivery: "steer", state: "enqueued" });

for (const [id, agent, ask] of [
  ["ses_backend", "backend-dev", "p-backend"],
  ["ses_review", "code-reviewer", "p-review"],
] as const) {
  session(id, agent, agent, "ses_room");
  events("session.status", { sessionID: id, status: { type: "busy" } });
  events("permission.asked", { sessionID: id, id: ask, permission: "bash", patterns: ["npm test"] });
}

session("ses_question", "QA questions", "qa-tester", "ses_room");
events("session.status", { sessionID: "ses_question", status: { type: "busy" } });
events("question.asked", {
  sessionID: "ses_question",
  id: "q-e2e",
  questions: [
    {
      question: "¿Qué base de datos?",
      header: "DB",
      options: [
        { label: "Postgres", description: "Relacional y potente" },
        { label: "SQLite", description: "Archivo local" },
      ],
    },
    {
      question: "¿Qué framework?",
      header: "Framework",
      options: [
        { label: "Next.js", description: "React con SSR" },
        { label: "Vite", description: "SPA ligera" },
      ],
    },
  ],
});

session("ses_frontend", "frontend-dev", "frontend-dev", "ses_room");
events("session.status", { sessionID: "ses_frontend", status: { type: "error" } });
events("session.error", { sessionID: "ses_frontend", error: { message: "build failed E2E" } });

events("message.updated", { info: { id: "conv_user", sessionID: "ses_backend", role: "user" } });
events("message.part.updated", { part: { id: "conv_u", sessionID: "ses_backend", messageID: "conv_user", type: "text", text: "Implementa la API", time: { start: 1, end: 2 } } });
events("message.updated", { info: { id: "conv_agent", sessionID: "ses_backend", role: "assistant", modelID: "e2e", cost: 0.012, tokens: { input: 125000, output: 1000, reasoning: 0 } } });
events("message.part.updated", { part: { id: "conv_a", sessionID: "ses_backend", messageID: "conv_agent", type: "text", text: "Informe final completo.\nSegunda linea del informe.", time: { start: 1, end: 2 } } });

hub.setTeam([
  { name: "jefe-oficina", description: "Lead", mode: "primary" },
  { name: "backend-dev", description: "Backend", mode: "subagent" },
  { name: "frontend-dev", description: "Frontend", mode: "subagent" },
  { name: "code-reviewer", description: "Reviewer", mode: "subagent" },
  { name: "qa-tester", description: "QA", mode: "subagent" },
]);
hub.setStyles({
  "jefe-oficina": { zone: "boss", label: "Jefe", shirt: "#3b5bdb", acc: "crown", accColor: "#ffd43b" },
  "backend-dev": { zone: "workbench", label: "Backend", shirt: "#68a063", acc: "hardhat" },
  "frontend-dev": { zone: "studio", label: "Frontend", shirt: "#ff6b9d", acc: "beret" },
  "code-reviewer": { zone: "review", label: "Reviewer", shirt: "#9b59b6", acc: "visor" },
  "qa-tester": { zone: "library", label: "QA", shirt: "#f59f00", acc: "headset" },
});
hub.setBudget(1);
hub.setQuestionControl(true);


await hub.listen();
console.log(`e2e fixture http://127.0.0.1:${port}/`);
process.on("SIGTERM", () => void hub.close().then(() => process.exit(0)));
process.on("SIGINT", () => void hub.close().then(() => process.exit(0)));
