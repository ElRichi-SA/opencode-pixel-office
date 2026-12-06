// Shared between plugin (server) and web UI.

export type AgentStatus = "idle" | "busy" | "retry" | "error" | "done";

export type ToolState = "pending" | "running" | "completed" | "error";

export interface ToolInfo {
  name: string;
  title: string;
  state: ToolState;
  callId: string;
  at: number;
}

export type FeedKind = "tool" | "text" | "think" | "prompt" | "status" | "spawn" | "error" | "todo" | "ask";

export interface FeedEntry {
  ts: number;
  kind: FeedKind;
  text: string;
}

export interface Todo {
  content: string;
  status: string;
  priority?: string;
}

export interface Snippet {
  text: string;
  kind: "text" | "think";
  at: number;
}

/** A user prompt waiting in the host's inbox for this session. */
export interface QueuedOrder {
  id: string;
  text: string;
  delivery?: string;
  at: number;
}

/** One control request recorded by the hub for the audit panel. */
export interface AuditEntry {
  at: number;
  action: string;
  sessionID: string;
  requestID?: string;
  decision?: string;
  /** permission title or short reason, never the prompt text */
  detail?: string;
  ok: boolean;
  error?: string;
  ip?: string;
}

export interface AskOption {
  label: string;
  description?: string;
}

export interface AskQuestion {
  question: string;
  header?: string;
  options: AskOption[];
  multiple?: boolean;
  custom?: boolean;
}

/** an open permission request or question the agent is blocked on */
export interface Ask {
  kind: "permission" | "question";
  id?: string;
  title: string;
  detail?: string;
  /** legacy/compact labels (first question), kept for older hosts and events */
  options?: string[];
  /** the first question accepts more than one label */
  multiple?: boolean;
  /** full question payload with descriptions and every question */
  questions?: AskQuestion[];
}

export interface Agent {
  id: string;
  roomId: string;
  parentId?: string;
  name: string;
  title: string;
  status: AgentStatus;
  waiting: boolean;
  ask?: Ask;
  /** files written/edited by this agent (most recent last) */
  files: string[];
  /** number of completed write/edit tool calls */
  edits: number;
  tool?: ToolInfo;
  snippet?: Snippet;
  /** prompts the host has accepted but not delivered yet */
  queue?: QueuedOrder[];
  todos: Todo[];
  tokens: number;
  cost: number;
  model?: string;
  createdAt: number;
  updatedAt: number;
  doneAt?: number;
  /** Receipt time of an incoming session event, never advanced by timer flushes. */
  lastActivityAt: number;
  waitingSince?: number;
  failure?: { at: number; message: string };
  outcome?: "completed" | "failed" | "interrupted";
  completedAt?: number;
  /** bumped whenever the stored conversation changes; the UI refetches on change */
  txRev?: number;
}

/** One stored message part, kept in full (capped) for the conversation viewer. */
export interface TranscriptEntry {
  id: string;
  ts: number;
  role: "user" | "assistant";
  kind: "text" | "think";
  text: string;
  /** false while the model is still streaming this part */
  done: boolean;
}

export interface Transcript {
  rev: number;
  entries: TranscriptEntry[];
  /** older entries were dropped to keep memory bounded */
  truncated: boolean;
}

export interface Room {
  id: string;
  title: string;
  directory: string;
  createdAt: number;
  updatedAt: number;
}

export interface AgentView extends Agent {
  feed: FeedEntry[];
}

export type ActivityState = "working" | "retrying" | "waiting" | "idle" | "failed";

export interface ActivityInterval {
  state: ActivityState;
  start: number;
  end?: number;
}

export interface ActivityRecord {
  agent: AgentView;
  firstObservedAt: number;
  intervals: ActivityInterval[];
  archived: boolean;
  truncated: boolean;
}

/** An agent configured in opencode, whether or not it has a session yet. */
export interface TeamAgent {
  name: string;
  description?: string;
  mode?: string;
}

/** Optional per-agent look/seat from `pixel-office.json` (`agents` map). */
export interface AgentStyle {
  zone?: string;
  label?: string;
  shirt?: string;
  acc?: string;
  accColor?: string;
}

export interface StoredActivity {
  id: string;
  name: string;
  title?: string;
  roomId: string;
  roomTitle: string;
  roomDirectory: string;
  firstObservedAt: number;
  intervals: ActivityInterval[];
  outcome?: string;
  archived: boolean;
  updatedAt: number;
  /** token/cost totals retained for the usage panel */
  tokens?: number;
  cost?: number;
}

export interface Snapshot {
  rooms: Room[];
  agents: AgentView[];
  now: number;
  history: ActivityRecord[];
  historyTruncated: boolean;
  /** configured agents (from the host), so the office can show the whole team up front */
  team?: TeamAgent[];
  /** per-agent look/seat overrides from the config */
  roles?: Record<string, AgentStyle>;
  /** optional USD budget for the warning shown in the usage panel */
  budget?: number;
  /** UI language from the config */
  locale?: string;
}

export type ControlRequest =
  | { action: "permission"; sessionID: string; requestID: string; decision: "once" | "always" | "reject" }
  | { action: "interrupt"; sessionID: string }
  | {
      action: "prompt";
      /** existing session to continue; when omitted the host creates one for `agent` */
      sessionID?: string;
      /** agent to start when there is no session yet */
      agent?: string;
      text: string;
    }
  | {
      action: "question";
      sessionID: string;
      requestID: string;
      /** one answer per question, each a list of selected labels */
      answers?: string[][];
      decision?: "reply" | "reject";
    }
  | { action: "session"; sessionID: string; op: "rename"; title: string }
  | { action: "session"; sessionID: string; op: "delete" };

export type Op =
  | { op: "room"; room: Room }
  | { op: "room-remove"; id: string }
  | { op: "agent"; agent: Agent }
  | { op: "agent-remove"; id: string }
  | { op: "history"; record: ActivityRecord }
  | { op: "history-remove"; id: string }
  | { op: "history-truncated" }
  | { op: "feed"; id: string; entry: FeedEntry }
  | { op: "team"; team: TeamAgent[] }
  | { op: "delegate"; from: string; to: string; label: string };
