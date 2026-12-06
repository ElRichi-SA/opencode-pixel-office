// UI strings. English is the source of truth; add a key there first, then translate it.
// The canvas art (room signs, ticker) stays as set dressing and is not translated.

export type Locale = "en" | "es";

const EN = {
  // header / chrome
  attention: "Needs attention",
  alertsOff: "🔔 Alerts",
  alertsOn: "🔕 Alerts",
  alertsSound: "🔔 Alerts ♪",
  alertsOffTitle: "Enable browser notifications for approvals, questions and failures",
  alertsOnTitle: "Notifications on – click to add a sound",
  alertsSoundTitle: "Notifications + sound on – click to turn off",
  alertsBlockedTitle: "The browser blocked notifications for this page",
  alertsNeedSecure: "Notifications need https or localhost",
  building: "▤ Building",
  search: "Search",
  searchAria: "Search agents or rooms",
  filterAria: "Filter by status",
  filterAll: "All states",
  filterWaiting: "Waiting",
  filterFailed: "Failed",
  filterBusy: "Busy",
  pin: "📌 Pin",
  pinned: "📌 Pinned",
  pinTitle: "Keep this room selected while following",
  threads: "Threads",
  threadsTitle: "Threads from the boss to everyone working",
  timelineToggle: "Timeline",
  follow: "Follow",
  allLabel: "All",
  readOnly: "read-only",
  contrast: "🎨 Contrast",
  contrastOn: "🎨 High contrast",
  contrastTitle: "Toggle high-contrast colors",
  sessionsAria: "Sessions",
  canvasAria: "Pixel office: agents at their desks",
  needsAttentionSummary: "Needs attention · all rooms",
  controlLog: "Control log",
  usage: "Usage",
  connected: "connected",
  disconnected: "disconnected – reconnecting…",
  connecting: "connecting…",

  // panel: lists
  assignments: "Assignments",
  activeTotal: "{busy} active · {total} total",
  onBreak: "On a break",
  team: "Team",
  ready: "{n} ready",
  noAssignments: "No assignments right now.",
  noMatches: "No matching assignments.",
  approveAll: "Approve all ({n})",
  approveAllConfirmOne: "Approve 1 request?",
  approveAllConfirmMany: "Approve {n} requests?",
  approveAllTitle: "Answer every pending permission in this room with Allow once",
  tempPill: "temp",
  teamPill: "team",

  // panel: person / team
  nowLabel: "Now",
  doneLabel: "Done",
  assignmentsCount: "{n} assignments",
  getsNext: "Gets the next matching assignment from the boss.",
  agentGone: "That agent is no longer configured.",
  noSession: "No session yet. Send an order to start one.",

  // composer
  sendOrder: "Send order",
  sendFollowup: "Send a follow-up…",
  orderFor: "Order for {name}",
  followupAria: "Follow-up message",
  stopAndSend: "Stop & send",
  stopAndSendTitle: "Interrupt the current run, then send this order",
  stop: "■ Stop",
  reallyStop: "Really stop?",
  sending: "sending…",
  orderSent: "order sent",
  replySent: "reply sent",
  stopping: "stopping…",
  stoppedSent: "stopped · order sent",
  stopSent: "stop sent",
  answerSent: "answer sent",
  rejected: "rejected",
  approved: "approved",
  renamed: "renamed",
  deleted: "deleted",
  answerCopied: "answer copied",
  copyFailed: "copy failed",
  errorPrefix: "Error: {message}",

  // detail
  archived: "Archived · {outcome} · read-only",
  outcomeCompleted: "completed",
  outcomeFailed: "failed",
  outcomeInterrupted: "interrupted",
  tokens: "Tokens",
  cost: "Cost",
  model: "Model",
  workingRetained: "Working · retained",
  waitingRetained: "Waiting · retained",
  observedSince: "Observed since {time}. Earlier activity unavailable.",
  historyTruncatedItems: "Earlier history truncated. ",
  paperStack: "Paper stack · {n} edits",
  todosLabel: "Todos {done}/{total}",
  activity: "Activity",
  nothingYet: "nothing yet",
  conversation: "Conversation",
  messages: "{n} messages",
  loadingConversation: "Loading conversation…",
  noMessages: "No messages yet.",
  truncatedMessages: "Earlier messages were dropped to keep memory bounded.",
  you: "You",
  final: "final",
  streaming: "streaming",
  queuedOrders: "Queued orders",

  // asks / questions
  question: "Question",
  approvalNeeded: "Approval needed",
  allowOnce: "Allow once",
  alwaysAllow: "Always allow",
  reject: "Reject",
  sendAnswers: "Send answers",
  questionOf: "Question {n} of {total}",
  chooseOne: "Choose one",
  chooseMany: "Choose one or more",
  answerAll: "Answer every question first",
  customHint: "Free-text answers: use the terminal",
  copy: "Copy",
  noQuestionApi: "This opencode version has no question API. Copy an option and answer in the terminal.",
  copyThisAnswer: "Copy this answer",
  controlsOff: "Controls off: {reason}",
  readOnlyReason: "read-only viewer",
  hint: "Click a person, a desk or a row for details.",
  waitingFor: "waiting for approval / an answer",
  noSessions: "no sessions",
  queued: "queued",
  notAvailable: "not available",
  tokensInline: "tokens",
  edits: "{n} edits",
  rename: "Rename",
  save: "Save",
  cancel: "Cancel",
  delete: "Delete",
  reallyDelete: "Really delete?",
  sessionTitleAria: "Session title",

  // attention
  nothingNeedsAttention: "Nothing needs attention.",
  waitingConnection: "Waiting for connection…",
  disconnectedNotice: "Disconnected — showing last received state. Inactivity checks paused.",
  kindApproval: "Approval",
  kindFailed: "Failed",
  kindQuestion: "Question",
  kindInactive: "Inactive",

  // audit
  noControls: "No controls yet.",
  auditApproval: "approval",
  auditStop: "stop",
  auditOrder: "order",
  auditAnswer: "answer",
  auditRateLimit: "rate limit",
  ok: "ok",

  // usage
  thisRoom: "This room: {tokens} tokens · {cost}",
  allRooms: "All rooms: {tokens} tokens · {cost}",
  budget: "Budget {amount} · {state}",
  exceeded: "exceeded",
  budgetOk: "ok",
  noUsage: "No usage observed in this room.",

  // notifications
  notifApproval: "Approval needed",
  notifQuestion: "Question",
  notifFailed: "Agent failed",
  notifNoActivity: "Agent has no activity",
  notifNoActivityBody: "{name} has not reported for {min} min.",

  // timeline
  activityWindow: "Activity window",
  minutes: "{n} minutes",
  hours2: "2 hours",
  work: "work",
  wait: "wait",
  noActivityRoom: "No activity in this room yet.",
  historyTruncatedNote: "Earlier history expired or truncated. ",
  observedNote: "Observed activity only · up to 2 hours in memory",
  disconnectedNote: " · disconnected, times paused",

  // statuses
  stateWorking: "working",
  stateIdle: "idle",
  stateRetrying: "retrying",
  stateError: "error",
  stateDone: "done",
  stateWaiting: "needs approval",
  stateReady: "ready",
  stateWaitingPlain: "waiting",
  stateFailed: "failed",
  timelineArchived: "archived (read-only)",
  timelineTruncated: "earlier history truncated",
} as const;

export type MessageKey = keyof typeof EN;

const ES: Record<MessageKey, string> = {
  attention: "Requiere atención",
  alertsOff: "🔔 Alertas",
  alertsOn: "🔕 Alertas",
  alertsSound: "🔔 Alertas ♪",
  alertsOffTitle: "Activa notificaciones del navegador para aprobaciones, preguntas y fallos",
  alertsOnTitle: "Notificaciones activas – clic para añadir sonido",
  alertsSoundTitle: "Notificaciones + sonido – clic para desactivar",
  alertsBlockedTitle: "El navegador bloqueó las notificaciones para esta página",
  alertsNeedSecure: "Las notificaciones necesitan https o localhost",
  building: "▤ Edificio",
  search: "Buscar",
  searchAria: "Buscar agentes o salas",
  filterAria: "Filtrar por estado",
  filterAll: "Todos los estados",
  filterWaiting: "Esperando",
  filterFailed: "Con error",
  filterBusy: "Ocupados",
  pin: "📌 Fijar",
  pinned: "📌 Fijada",
  pinTitle: "Mantener esta sala seleccionada al seguir",
  threads: "Hilos",
  threadsTitle: "Hilos del jefe hacia quienes trabajan",
  timelineToggle: "Cronología",
  follow: "Seguir",
  allLabel: "Todas",
  readOnly: "solo lectura",
  contrast: "🎨 Contraste",
  contrastOn: "🎨 Alto contraste",
  contrastTitle: "Alternar colores de alto contraste",
  sessionsAria: "Sesiones",
  canvasAria: "Oficina pixel: agentes en sus escritorios",
  needsAttentionSummary: "Requiere atención · todas las salas",
  controlLog: "Registro de control",
  usage: "Uso",
  connected: "conectado",
  disconnected: "desconectado – reconectando…",
  connecting: "conectando…",

  assignments: "Asignaciones",
  activeTotal: "{busy} activos · {total} en total",
  onBreak: "Descansando",
  team: "Equipo",
  ready: "{n} listos",
  noAssignments: "No hay asignaciones ahora.",
  noMatches: "Sin asignaciones que coincidan.",
  approveAll: "Aprobar todo ({n})",
  approveAllConfirmOne: "¿Aprobar 1 solicitud?",
  approveAllConfirmMany: "¿Aprobar {n} solicitudes?",
  approveAllTitle: "Responder a todas las solicitudes pendientes de esta sala con Permitir una vez",
  tempPill: "temporal",
  teamPill: "equipo",

  nowLabel: "Ahora",
  doneLabel: "Hechas",
  assignmentsCount: "{n} asignaciones",
  getsNext: "Recibe la siguiente asignación del jefe.",
  agentGone: "Ese agente ya no está configurado.",
  noSession: "Aún no hay sesión. Envía una orden para crearla.",

  sendOrder: "Enviar orden",
  sendFollowup: "Enviar seguimiento…",
  orderFor: "Orden para {name}",
  followupAria: "Mensaje de seguimiento",
  stopAndSend: "Parar y enviar",
  stopAndSendTitle: "Interrumpe la ejecución actual y envía esta orden",
  stop: "■ Parar",
  reallyStop: "¿Parar de verdad?",
  sending: "enviando…",
  orderSent: "orden enviada",
  replySent: "respuesta enviada",
  stopping: "parando…",
  stoppedSent: "parado · orden enviada",
  stopSent: "parada enviada",
  answerSent: "respuesta enviada",
  rejected: "rechazada",
  approved: "aprobada",
  renamed: "renombrada",
  deleted: "eliminada",
  answerCopied: "respuesta copiada",
  copyFailed: "no se pudo copiar",
  errorPrefix: "Error: {message}",

  archived: "Archivada · {outcome} · solo lectura",
  outcomeCompleted: "completada",
  outcomeFailed: "fallida",
  outcomeInterrupted: "interrumpida",
  tokens: "Tokens",
  cost: "Coste",
  model: "Modelo",
  workingRetained: "Trabajando · retenido",
  waitingRetained: "Esperando · retenido",
  observedSince: "Observado desde {time}. Actividad anterior no disponible.",
  historyTruncatedItems: "Historial anterior truncado. ",
  paperStack: "Pila de papeles · {n} ediciones",
  todosLabel: "Tareas {done}/{total}",
  activity: "Actividad",
  nothingYet: "nada todavía",
  conversation: "Conversación",
  messages: "{n} mensajes",
  loadingConversation: "Cargando conversación…",
  noMessages: "Aún no hay mensajes.",
  truncatedMessages: "Se descartaron mensajes antiguos para acotar la memoria.",
  you: "Tú",
  final: "final",
  streaming: "en curso",
  queuedOrders: "Órdenes en cola",

  question: "Pregunta",
  approvalNeeded: "Aprobación necesaria",
  allowOnce: "Permitir una vez",
  alwaysAllow: "Permitir siempre",
  reject: "Rechazar",
  sendAnswers: "Enviar respuestas",
  questionOf: "Pregunta {n} de {total}",
  chooseOne: "Elige una",
  chooseMany: "Elige una o más",
  answerAll: "Responde todas las preguntas primero",
  customHint: "Respuestas libres: usa la terminal",
  copy: "Copiar",
  noQuestionApi: "Esta versión de opencode no tiene API de preguntas. Copia una opción y responde en la terminal.",
  copyThisAnswer: "Copiar esta respuesta",
  controlsOff: "Controles desactivados: {reason}",
  readOnlyReason: "visor de solo lectura",
  hint: "Haz clic en una persona, un escritorio o una fila para ver detalles.",
  waitingFor: "esperando aprobación / una respuesta",
  noSessions: "sin sesiones",
  queued: "en cola",
  notAvailable: "no disponible",
  tokensInline: "tokens",
  edits: "{n} ediciones",
  rename: "Renombrar",
  save: "Guardar",
  cancel: "Cancelar",
  delete: "Eliminar",
  reallyDelete: "¿Eliminar de verdad?",
  sessionTitleAria: "Título de la sesión",

  nothingNeedsAttention: "Nada requiere atención.",
  waitingConnection: "Esperando conexión…",
  disconnectedNotice: "Desconectado — mostrando el último estado recibido. Comprobaciones en pausa.",
  kindApproval: "Aprobación",
  kindFailed: "Fallo",
  kindQuestion: "Pregunta",
  kindInactive: "Inactivo",

  noControls: "Aún no hay controles.",
  auditApproval: "aprobación",
  auditStop: "parada",
  auditOrder: "orden",
  auditAnswer: "respuesta",
  auditRateLimit: "límite de peticiones",
  ok: "ok",

  thisRoom: "Esta sala: {tokens} tokens · {cost}",
  allRooms: "Todas las salas: {tokens} tokens · {cost}",
  budget: "Presupuesto {amount} · {state}",
  exceeded: "superado",
  budgetOk: "ok",
  noUsage: "No se observó uso en esta sala.",

  notifApproval: "Aprobación necesaria",
  notifQuestion: "Pregunta",
  notifFailed: "Agente fallido",
  notifNoActivity: "Agente sin actividad",
  notifNoActivityBody: "{name} no reporta desde hace {min} min.",

  activityWindow: "Ventana de actividad",
  minutes: "{n} minutos",
  hours2: "2 horas",
  work: "trabajo",
  wait: "espera",
  noActivityRoom: "Aún no hay actividad en esta sala.",
  historyTruncatedNote: "El historial anterior expiró o se truncó. ",
  observedNote: "Solo actividad observada · hasta 2 horas en memoria",
  disconnectedNote: " · desconectado, tiempos en pausa",

  stateWorking: "trabajando",
  stateIdle: "inactivo",
  stateRetrying: "reintentando",
  stateError: "error",
  stateDone: "hecho",
  stateWaiting: "necesita aprobación",
  stateReady: "listo",
  stateWaitingPlain: "esperando",
  stateFailed: "fallido",
  timelineArchived: "archivada (solo lectura)",
  timelineTruncated: "historial anterior truncado",
};

const LOCALES = new Set(["en", "es"]);
let current: Locale = "en";

export function setLocale(value: string | undefined): Locale {
  const next = (value ?? "").toLowerCase().slice(0, 2);
  current = LOCALES.has(next) ? (next as Locale) : "en";
  if (typeof document !== "undefined") document.documentElement.lang = current;
  return current;
}

export function getLocale(): Locale {
  return current;
}

export function localeTag(): string {
  return current === "es" ? "es-ES" : "en-US";
}

export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  const template = (current === "es" ? ES[key] : EN[key]) ?? EN[key] ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => (vars[name] === undefined ? `{${name}}` : String(vars[name])));
}

/** Translate data-i18n* attributes in the static HTML shell. */
export function applyStatic(root: ParentNode | undefined = typeof document === "undefined" ? undefined : document) {
  if (!root) return;
  root.querySelectorAll<HTMLElement>("[data-i18n]").forEach((node) => {
    node.textContent = t(node.dataset.i18n as MessageKey);
  });
  root.querySelectorAll<HTMLElement>("[data-i18n-placeholder]").forEach((node) => {
    if (node instanceof HTMLInputElement) node.placeholder = t(node.dataset.i18nPlaceholder as MessageKey);
  });
  root.querySelectorAll<HTMLElement>("[data-i18n-aria]").forEach((node) => {
    node.setAttribute("aria-label", t(node.dataset.i18nAria as MessageKey));
  });
  root.querySelectorAll<HTMLElement>("[data-i18n-title]").forEach((node) => {
    node.title = t(node.dataset.i18nTitle as MessageKey);
  });
}
