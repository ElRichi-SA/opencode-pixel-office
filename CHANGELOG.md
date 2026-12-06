# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [0.5.0] – 2026-12-05

### Added

- **Compact session switcher.** The header shows only the current session; a ▾ menu lists the others on desktop and
  mobile, with the active room, project, agent count and a green working square in both places.
- **Mobile options menu.** The mobile header keeps only the logo and session switcher; alerts, contrast, building,
  search, filter, pin, threads/timeline/follow/all and the connection state live in an **Options** section of the
  session menu.
- **Mobile floor bar.** Above the office on phones, restoring the old elevator plate (glyph, floor and project)
  and opening the building view; the in-canvas elevator badge is hidden on small screens.
- **Complete question prompts.** `question.asked` now keeps every question, its header, `multiple`/`custom` flags
  and every option description. The panel renders each option once with its description, shows all questions, and
  keeps **Send answers** disabled until every question is answered; answers are sent in question order. Hosts
  without `question.reply` keep the copy-to-terminal fallback. Limits: 10 questions, 12 options, 300-char
  descriptions. Without a host question API, options are selectable per question and **Insert into message** appends
  the ordered answers to the order composer; **Copy answers** copies the same text. A normal message may not unblock
  the question, so the terminal remains the reliable fallback.

### Fixed

- **Finished subagents keep their usage.** Archiving a done agent preserves a token/cost baseline; the Usage panel
  merges live agents with the retained history (live wins, no double counting); persisted history keeps token/cost
  totals; and live sessions restore their cumulative `session.list` usage at startup. Totals no longer drop to the
  orchestrator when children finish, and a revived agent adds new usage to its previous total.
- An archived history entry is unarchived when a timestamped live session event arrives, and persisted history now
  ignores records whose id is not an opencode session (`ses_…`), keeping test data out of the real file.

### Changed

- The test suite now covers 115 unit cases and 10 Playwright E2E checks.

## [0.4.2] – 2026-12-05

### Fixed

- **Pending permissions survive restarts and reloads.** Startup seeding now asks the host for pending permissions
  (`permission.list` per recent session) and re-surfaces them, so a plugin reload cannot hide an approval that is
  still waiting.

## [0.4.1] – 2026-12-05

### Fixed

- **Permissions from another opencode process.** Startup seeding no longer registers ownership of sessions a
  process only saw in the session list, and a forwarded owner overrides a seeded route. Replies now reach the
  process that holds the permission instead of failing with *Permission request not found*.
- A vanished permission/question clears the stale ask instead of leaving the agent waiting forever, and JSON
  control errors are shown without the nested `Error: Error:` prefix.

## [0.4.0] – 2026-12-05

### Added

- **English/Spanish UI.** `locale` in `pixel-office.json` (or `?lang=es` in the URL) translates the header, panel,
  conversations, queues, approvals, attention queue, control log, usage, notifications and timeline. Canvas art
  (room signs, ticker) stays untranslated.
- **Optional Prometheus metrics.** `metrics: true` exposes `/metrics` with clients, rooms, agents, waiting,
  errors, control results, rate-limit hits and SSE drops; it uses the normal token/loopback auth.
- **High-contrast theme.** The 🎨 header toggle sets `data-theme="contrast"`, persists in `localStorage` and
  translates with the rest of the UI; canvas art keeps its palette.
- **Persisted activity history (opt-out).** Closed activity intervals are mirrored to
  `~/.local/share/opencode/pixel-office/history.jsonl` (mode 600, 7 days / 10 MB) and restored on start, so the
  timeline survives restarts within the 2-hour window. Only names, room titles/folders, states and timestamps are
  stored (titles can echo a prompt); prompts, commands and tool data never are. Disable with `persistHistory: false` / `PIXEL_OFFICE_PERSIST=0`.

### Changed

- **SSE batching and backpressure.** Ops are flushed every 50 ms with replaceable ops coalesced per agent/room;
  clients more than 512 KB behind are skipped until they drain and then receive a full snapshot.
- **Size budget.** The built plugin is checked against 1.5 MB raw / 400 KB gzip in the unit suite.
- The test suite now covers 104 unit cases and 7 Playwright E2E checks (including the Spanish UI and high contrast).

## [0.3.0] – 2026-12-03

### Added

- **Full conversation viewer.** Select an agent and the panel shows every user prompt and the complete replies
  (not the 90-character snippet), with the last answer marked *final*. Text is fetched lazily from
  `GET /api/transcript?id=…` so snapshots and SSE stay small; per agent the store keeps up to 200 messages /
  120k characters and reports when older ones were dropped.
- `session.inbox.enqueued` (and `session.next.prompted` where the host exposes it) are mapped on V2, so user
  messages are recorded with their role, appear in the activity feed and the conversation.
- **Browser alerts.** A header button enables notifications for approvals, questions, failures and busy agents
  with no activity for 10 minutes (off → alerts → alerts + sound). Requests are deduplicated, nothing pending at
  page load is replayed, and the tab title shows the pending count. Alerts only pop while the page is hidden;
  the button explains the https/localhost requirement on insecure origins.
- **Question answers from the panel.** New `question` control with `answers`/`decision`, a `question` capability
  in `/api/caps`, option buttons (single and multi-select) and *Reject*. When the host has no `question.reply`
  the panel offers copy buttons and keeps the terminal instructions.
- **Configured agents at real desks.** `pixel-office.json` accepts an `agents` map (`zone`, `label`, `shirt`,
  `acc`, `accColor`) sent in snapshots as `roles`; the office seats those agents before the fictional staff, binds
  root/subagent sessions to their own people, and ignores invalid styles.
- **Queued orders and steering.** Inbox events (`session.inbox.enqueued/delivered/cancelled`) maintain a bounded
  per-agent queue shown in the panel, and **Stop & send** interrupts the current run before prompting. Accepted
  orders are visible as `steer`/`queue` until the host delivers them.
- **Batch approvals.** The room header offers *Approve all (n)* behind a two-click confirmation and answers every
  pending permission with *Allow once*.
- **Control log and rate limit.** The hub records the last 200 controls (action, session, decision, error, client)
  and serves them at `GET /api/audit`; the panel shows them under *Control log*. `/api/control` allows 30 requests
  per 10 seconds per client and returns `429` with `Retry-After`.
- **Usage and budget.** The panel aggregates tokens and cost per room and across all rooms, lists the top agents,
  and warns when the optional `budget` (USD) is exceeded. Informational only.
- **Search, filters and pinned rooms.** Header search across rooms/projects/agents, an all/waiting/failed/busy
  filter that keeps ancestor rows, and a Pin button that keeps *Follow* on the chosen room.
- **Session actions.** Inline rename and two-click delete in the detail header, routed through `session.update` /
  `session.remove` (V1 fallback included).
- **Read-only viewer token.** `viewerToken` can read state, conversations, transcripts and the control log but every
  mutating route returns 403; the UI shows a read-only badge and hides controls.
- **Keyboard, screen-reader and mobile pass.** `Enter` sends an order, `Shift+Enter` adds a line, `Esc` clears the
  selection; visible focus rings, `aria-current` on selections, live regions for control feedback and the
  attention count; `prefers-reduced-motion` stops blinking and makes characters teleport; on phones the header
  stays visible, tap targets grow, the composer uses 16px text and the selected detail moves to the top.

### Testing and delivery

- CI matrix (Node 22/24 × Linux/macOS/Windows) running typecheck and the unit suite; a separate Playwright job
  runs the end-to-end suite against a deterministic fixture.
- Tag-driven release: builds `dist/pixel-office.js`, writes a SHA-256 checksum, publishes the GitHub release and
  optionally publishes to npm when `NPM_TOKEN` is configured.
- Weekly upstream check opens a de-duplicated issue when the original project moves ahead.
- Playwright E2E covers approvals, batch approvals, queue + Stop & send, full conversations, the viewer role,
  mobile layout and a frozen-canvas visual baseline (`npm run test:e2e`, `npm run test:e2e:update`).

### Changed

- The unit suite now covers 92 cases, including notifications, the conversation API/cache and keyboard/ARIA
  behaviour in the panel, agent-style validation, question answers, the order queue, batch approvals, the
  control log, the rate limit, viewer roles, usage, filters and session actions.

## [0.2.0] – 2026-12-02

Fork release ([ElRichi-SA/opencode-pixel-office](https://github.com/ElRichi-SA/opencode-pixel-office)) focused on
opencode 2.4.x. The `0.1.0` release below comes from the original project.

### Fixed

- opencode 2.x permission events are mapped for both shapes (`permission.asked/replied` and
  `permission.v2.asked/replied`), so *Allow once / Always allow / Reject* and *Stop* reach the host.
- Real question events (`question.asked/replied/rejected`, `question.v2.*`) are shown in the UI; the adapter
  previously expected `form.*`.
- `/api/control` and `/api/ingest` return `400` for malformed JSON and invalid actions instead of `500`.
- The configured agent list is retried while opencode discovers `agent/*.md` files asynchronously.
- The standalone demo answers orders instead of reporting an interrupt error.

### Added

- Send orders from the panel to a running session, or to a configured agent without one (the host creates the
  session). New `prompt` control, routed to the process that owns the session.
- Configured agents are exposed in `/api/state` as `team` and listed in a **Team** section before they ever run.
- A composer with draft preservation and inline feedback in the agent panel.
- Tests for V2 questions/permissions, prompt routing, JSON hardening, the team snapshot and both composer paths
  (65 tests).

## [0.1.0] – 2026-10-25

First public release.

### Added

- opencode plugin (1.x hooks and 2.x `setup(ctx)` API) that serves a web UI from the opencode process.
- Top-down pixel-art office with walled rooms, a permanent named team, temps on laptops, a lounge with TV,
  a game room and a cat corner.
- Paper workflow: assignments from the boss's outbox, pages stack up with every edit, reports go back to the inbox.
- Live speech bubbles with tool icons, streamed text and reasoning.
- Side panel with assignments, activity feed, todos, edited files, tokens and cost.
- Approvals (*Allow once / Always allow / Reject*) and a two-step stop from the UI, routed to the opencode
  process that owns the session.
- Needs-attention queue across all rooms: approvals, questions, failures and inactive agents.
- Threads, an activity timeline with 15/60/120-minute windows and in-memory history.
- Building view with one floor per project and an elevator; day/night lighting; phone layout.
- Multi-process support: additional opencode processes forward their events to the one that owns the port.
- Cross-platform installer (`install.sh`, `install.ps1`) with `pixel-office.json` settings.
- Security: localhost-only default, optional token, DNS-rebinding protection, nonce-protected controls,
  strict CSP, embedded font, opt-in debug sampling.

[0.1.0]: https://github.com/gingerthighs/opencode-pixel-office/releases/tag/v0.1.0
[0.2.0]: https://github.com/ElRichi-SA/opencode-pixel-office/releases/tag/v0.2.0
[0.3.0]: https://github.com/ElRichi-SA/opencode-pixel-office/releases/tag/v0.3.0
[0.4.0]: https://github.com/ElRichi-SA/opencode-pixel-office/releases/tag/v0.4.0
[0.4.1]: https://github.com/ElRichi-SA/opencode-pixel-office/releases/tag/v0.4.1
[0.4.2]: https://github.com/ElRichi-SA/opencode-pixel-office/releases/tag/v0.4.2
[0.5.0]: https://github.com/ElRichi-SA/opencode-pixel-office/releases/tag/v0.5.0
