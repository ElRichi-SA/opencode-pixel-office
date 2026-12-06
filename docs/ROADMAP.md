# Roadmap — implementation plan for the fork

Status: active · applies to `0.4.2` (opencode 2.4.x V2 host) · owner: ElRichi-SA

This plan lists what could be added to `opencode-pixel-office` next, ordered by user value against effort.
It assumes the constraints of the current design, which should not regress:

- **One self-contained file**, zero runtime dependencies, no CDN or third-party calls.
- **Local-first**: loopback by default, token for LAN/Tailscale, nonce-protected controls.
- **Host-agnostic**: keep the V1 adapter working; every V2 feature degrades gracefully when the API is missing.
- **Every item ships with tests and docs.** `npm run typecheck && npm test` must stay green.

Estimates use S ≤ 2 days, M 3–5 days, L 5–10 days (one developer, including tests and docs).

## Priority overview

| ID | Item | Value | Effort | Risk | Target |
|----|------|-------|--------|------|--------|
| A1 | Answer questions from the UI | very high | M | API dependency | partial |
| A2 | Custom agents at real desks (roles config) | high | M | low | done |
| A3 | New session in a chosen project/directory | high | M | host limitation | blocked |
| A4 | Notifications (browser + title badge + sound) | high | S | low | done |
| A5 | Mobile + accessibility pass | high | M | low | done |
| A6 | Persist history across restarts | medium | M | privacy | done |
| A7 | Markdown rendering and copy buttons in the conversation | medium | S | low | later |
| B1 | Order queue and steering (inbox) | high | M | medium | partial |
| B2 | Approval policies and audit log | high | M | security | partial |
| B3 | Cost / token dashboard with budgets | medium | S | low | done |
| B4 | Session management (rename, archive, delete) | medium | S | low | partial |
| B5 | Read-only viewer role / token scopes | medium | M | security | done |
| B6 | Search, filters and pinned rooms | medium | S | low | done |
| C1 | i18n (en/es) | medium | S | low | done |
| C2 | CI matrix + release automation + npm | high | M | low | done |
| C3 | E2E and visual regression tests | high | M | low | done |
| C4 | Performance budget and SSE backpressure | medium | M | low | done |
| C5 | Optional metrics / uptime endpoint | low | S | low | done |
| C6 | Themes and reduced-motion presets | low | S | low | partial |

---

## Phase 1 — finish the control surface (0.3)

> **Shipped already (0.2.x):** the full conversation viewer — `/api/transcript` plus the panel's
> *Conversation* section — and V2 user prompts (`session.inbox.enqueued` / `session.next.prompted`). A2 (configured
> agents at real desks), A4 (browser alerts + title badge) and A5 (keyboard, ARIA, reduced motion and mobile pass)
> are done. A1 is partly done: the control, capability, option buttons and copy fallback ship, while an upstream
> `question.reply` is still needed for real answers, but the question UI now shows every question, option and
> description once, with answers sent in order and send blocked until all are answered. The base conversation
> renders plain text; A7 adds formatting and copy actions. B1 ships the queue view, Stop & send and batch approvals; cancelling a queued item waits for a
> host API. B2 ships the rate limit, the control log and batch approvals; per-project auto-approve policies remain.
> B3 (usage + budget), B5 (viewer token) and B6 (search/filter/pin) are done. B4 ships rename and delete; the host
> exposes no archive API yet. C2 (CI + releases) and C3 (E2E + visual baseline) are done.
>
> **Decision (2026-12-03):** the remaining A1 (upstream `question.reply`), A3 (project directory) and A6
> (persistence) move to the **end** of the roadmap. A6 is now done: activity history is persisted (opt-out). C1 (English/Spanish UI) and C4 (SSE batching, backpressure
> and the size budget), C5 (metrics) and part of C6 (high-contrast theme) are done.

### A1. Answer questions from the UI (partial: control + fallback shipped)

The office already detects `question.asked` and shows the options, but the V2 plugin host has no
`ctx.question.reply`. The opencode **HTTP API does**: `POST /question/{requestID}/reply` with
`{ answers: string[][] }`, and `POST /question/{requestID}/reject`.

Two tracks:

1. **Upstream-first:** propose `question.list/reply/reject` on `@opencode/plugin` (same shape as
   `permission`). Once exposed, wire it in `src/plugin.ts` and add buttons to `askBox()` in
   `web/panel.ts`, mirroring the permission flow. This is the clean solution.
2. **Fallback in the meantime:** the UI keeps the question visible with a *Copy answer* / *Copy request ID*
   action and a deep link/instructions for the terminal. No hidden hacks that guess the server port.

Acceptance: a pending question can be answered from the browser when the host supports it; otherwise the
copy path works, with a test for the new control action. Add `question` to `ControlRequest` and route it
like `permission`.

### A2. Custom agents at real desks (done)

Today only the nine named staff have desks; unknown agents (e.g. `jefe-oficina`, `backend-dev`) run as
"temps". The configured team is listed in the panel but does not appear in the office until it works.

- Extend `pixel-office.json`:

```json
{
  "agents": {
    "jefe-oficina": { "zone": "boss", "label": "Jefe", "shirt": "#3b5bdb", "acc": "crown" },
    "backend-dev": { "zone": "workbench", "label": "Backend" },
    "frontend-dev": { "zone": "studio", "label": "Frontend" },
    "qa-tester": { "zone": "review", "label": "QA" },
    "devops": { "zone": "open", "label": "DevOps" }
  }
}
```

- `web/roles.ts`: `teamOf()`/`roleOf()` consult the config first, then the built-in table, then a
  deterministic fallback. Unknown config entries still get a stable look from the hash.
- `web/scene.ts`: staff are created from the configured roster for the current room/directory, so the
  whole team is seated before the first session. Bind an agent session to its named desk when it starts.
- Validate the mapping in `src/config.ts` (zone whitelist, HEX colors) and surface it read-only in the
  panel. No config → current behaviour.
- Tests: mapping precedence, unknown zone rejection, seat binding.

### A3. New session in a chosen project (blocked by the host)

**Probe result (2026-12-05):** `ctx.session.move({ sessionID, directory })` accepts the argument but does not change
the session location for existing directories; a missing directory returns `Session.DestinationNotFoundError`.
`path`/`location` are rejected by the schema. Cross-project session creation is therefore not viable without an
upstream API; the UI continues to state that new sessions use the host's directory.

`ctx.session.create({ agent, title, directory })` accepts but **ignores** `directory` in 2.4.x; sessions
land in the host's location. Options, in order:

1. If the V2 host ever honours `directory`/`workspaceID`, pass it through (already shaped in the code).
2. Otherwise, create the session from the local opencode HTTP API (`POST /session?directory=…`) when the
   plugin can reach it. Requires a supported way to learn the server URL; investigate
   `ctx.options`, `ctx.app`, env vars and the opencode state DB. Do **not** scan ports blindly.
3. Until then, keep the limitation explicit in the UI: orders to an agent without a session show
   *"creates the session in the host's directory"*, and offer a project picker only for existing sessions.

Acceptance: new sessions can be created in a user-selected project on at least one host path; otherwise
the UI is honest about where it will run.

### A4. Notifications (done)

- Browser `Notification` for: new approval, new question, run failed, agent idle for >N minutes.
- Permission is requested once from a visible button (no prompt on load); respect a config flag.
- Title badge (`(3) Pixel Office`) and an optional short chime (off by default, `prefers-reduced-motion`
  aware). No external push service.
- Do not notify for events older than the page load, and deduplicate per request ID.

Acceptance: notifications fire once per event, can be disabled, and survive reconnects without duplicates.

### A5. Mobile and accessibility pass (done)

- Keyboard: tab order through rooms → agents → composer, `Enter` to send (`Shift+Enter` newline),
  `Esc` to clear selection, visible focus rings.
- ARIA: labels for canvas hotspots and icon-only buttons, `aria-live` for the attention counter, a
  DOM "list view" fallback that mirrors agents/status for screen readers.
- Contrast check of all pills/bubbles at WCAG AA; honor `prefers-reduced-motion` (disable walking and
  blinking) and `prefers-color-scheme`.
- Mobile: bottom-sheet detail panel, larger tap targets, safe-area insets, avoid 100vh jumps.
- Test with the existing accessibility skill and add snapshot tests for the DOM list.

### A6. Persist history across restarts (done)

History is in memory and disappears on restart (documented limitation).

- Append compacted activity intervals to `~/.local/share/opencode/pixel-office/history.jsonl`
  (mode 600), rotate at ~10 MB, keep 7 days, opt-out via config.
- Load on start, merge with live events by session ID and timestamps; mark truncated ranges.
- Never store prompt text or commands in this file — only agent name, state and timestamps.
- Tests: rotation, malformed lines, merge, opt-out.

### A7. Markdown and copy actions in the conversation (medium, S)

The shipped viewer renders plain text with `white-space: pre-wrap`, which is safe but shows `**`, backticks and
tables literally. Add a **safe** renderer built with DOM nodes (never `innerHTML`):

- paragraphs, headings, lists, blockquotes, inline code and fenced code blocks (monospace, horizontally
  scrollable);
- links rendered as text plus an explicit external link, with `rel="noreferrer"` and no automatic navigation;
- no raw HTML and no remote images (CSP already forbids them).
- Per-message **Copy** button using `navigator.clipboard` with a selection fallback (the UI may be served over
  plain HTTP on a LAN, where the Clipboard API is unavailable); a **Copy final answer** action on the last reply.
- Keep a "raw text" toggle for copy/paste fidelity.

Acceptance: a markdown-heavy answer is readable, no script or remote content executes, and copy works on both
`https` and plain `http`.

---

## Phase 2 — control center (0.4)

### B1. Order queue and steering (partial)

- Show the session's inbox/queued prompts (opencode's V2 `session.inbox.*` events) in the panel.
- Send several orders while busy; cancel a queued one; *Stop & send* = interrupt with a follow-up.
- Distinguish "accepted by host" from "model started" in the composer feedback (events already exist:
  `session.next.prompt.admitted`, `session.next.prompted`).
- Tests for queue rendering and cancel routing.

### B2. Approval policies and audit log (partial)

- Audit: append every control decision (who/what/when/decision) to a local log, viewable in the panel.
- Policies per project: "always allow this pattern for this session/project" as a UI convenience,
  clearly separate from opencode's own permission config. Never edit the user's config silently.
- Batch approvals (approve all pending in a room) with explicit confirmation.
- Rate limit `/api/control` (e.g. 20 req/10 s per nonce/IP) and return 429.

### B3. Cost / token dashboard (done)

Aggregate existing `session.usage.updated` data: per room, per agent, per day; estimated cost; optional
budget warning (banner only, no automatic stop). Pure client-side computation over the timeline data.

### B4. Session management (partial: rename + delete)

Rename, archive (hide from tabs) and delete sessions from the panel, behind a confirmation. Uses
`ctx.session.update/remove`; emit the corresponding ops so other viewers update. Deletion of a root
session removes its room in the store.

### B5. Read-only viewer role / token scopes (done)

Two tokens or a `role` claim: `viewer` (SSE/state only, no `/api/control`) and `controller`. Useful for
wall displays, phones and dashboards. Keep the nonce requirement; add tests that a viewer token gets 403
on every mutating route.

### B6. Search, filters and pinned rooms (done)

Search agents/rooms by name or directory; filters "waiting", "failed", "busy"; pin rooms so *Follow*
does not move away. Persist in `localStorage` only.

---

## Phase 3 — ship and maintain (0.5 → 1.0)

### C1. i18n (done)
Extract UI strings into `web/i18n.ts` (en, es) with a `locale` config. Keep `textContent`-only rendering.

### C2. CI, releases and npm (done)
- GitHub Actions: matrix Node 22/24 × Linux/macOS/Windows running `typecheck` + `test`.
- Tag-driven release: build `dist/pixel-office.js`, attach it with a SHA-256 checksum, generate notes
  from the changelog, and publish to npm (`opencode-pixel-office-fork` or a scoped name).
- `install.sh` verifies the checksum; add `--version` and `--check`.
- Upstream sync: a scheduled job opens a PR when `gingerthighs/opencode-pixel-office` moves ahead.

### C3. E2E and visual regression (done)
Playwright against `npm run mock`: send an order, approve, stop, switch rooms, resize mobile. Screenshot
the canvas at fixed times (deterministic seed) and diff with a small tolerance.

### C4. Performance budget (done)
- Cap ops per SSE message, coalesce `agent` ops per tick, and drop unchanged fields.
- Budget: < 2 % CPU idle, < 50 ms scripting per frame, < 1 MB JS gzip.
- Add `trace`/CPU benchmarks in CI for the panel render path.

### C5. Optional metrics endpoint (done)
`GET /metrics` (opt-in, token required): connected clients, rooms, agents, pending approvals, SSE drops.
No agent content.

### C6. Themes (partial: high contrast done)
Seasonal/day-night skins, zoom levels, high-contrast theme; all procedural, no external assets.

---

## Explicit non-goals

- No cloud hosting, accounts or telemetry.
- No arbitrary command execution from the browser beyond opencode's own prompt path.
- No editing of opencode's permission configuration without an explicit user action.
- No third-party sprites, fonts or CDNs.
- No 3D/isometric rewrite; the pixel office stays a canvas renderer.

## Dependencies and risks

| Risk | Impact | Mitigation |
|------|--------|------------|
| opencode changes V2 event names again | approvals/questions break | Adapter isolates mapping in `src/v2.ts`; keep a debug sample mode and tests with recorded payloads |
| No `question.reply` in the plugin host | questions stay terminal-only | Upstream PR + copy-answer fallback |
| `session.create` ignores directory | orders land in the wrong project | HTTP API path when available; explicit UI warning |
| History persistence contains sensitive text | privacy | store only agent/room metadata (titles may echo prompts); opt-out; mode 600 |
| Fork drift from upstream | merge pain | small, isolated commits; CI; scheduled upstream PR |

## Suggested order of work

1. **A4 + A5** (quick wins, no API risk) → done in 0.3.0.
2. **A1 fallback + upstream PR**, **A2** → A2 and the A1 fallback are done; the upstream PR remains.
3. **B1 + B2** → queue, Stop & send, batch approvals, control log and rate limit are done; cancel/policies remain.
4. **C2 + C3** → done: CI matrix, tag-driven release with checksum, Playwright E2E and a frozen-canvas baseline.
5. **C6 remainder** (zoom/seasonal skins) as capacity allows. **A6 is done**; **A3 is blocked** by the host's
   `session.move`; only the **A1 upstream proposal** remains.
