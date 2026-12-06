<div align="center">

# 🏢 opencode Pixel Office

**Watch your opencode orchestrator and its subagents work live – in a top-down pixel-art office.**

An opencode plugin that starts a tiny web server inside the opencode process and turns every session, tool call and
delegation into office life: the boss hands out assignments on paper, the team works at their desks, and whoever
has nothing to do takes a break in the lounge.

> **This is a fork of [gingerthighs/opencode-pixel-office](https://github.com/gingerthighs/opencode-pixel-office).**
> Maintained by [ElRichi-SA](https://github.com/ElRichi-SA). It keeps the original design, MIT license and credits,
> and adds the fixes and features listed in [Changes in this fork](#-changes-in-this-fork).

[![CI](https://github.com/ElRichi-SA/opencode-pixel-office/actions/workflows/ci.yml/badge.svg)](https://github.com/ElRichi-SA/opencode-pixel-office/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/ElRichi-SA/opencode-pixel-office)](https://github.com/ElRichi-SA/opencode-pixel-office/releases)
![Version](https://img.shields.io/badge/version-0.4.2-ffd43b)
![opencode](https://img.shields.io/badge/opencode-1.x%20%7C%202.x-ffd43b)
![oh-my-opencode](https://img.shields.io/badge/oh--my--opencode-slim%20%26%20classic-7048e8)
![Node](https://img.shields.io/badge/build-node%20%E2%89%A5%2022.18-339933?logo=node.js&logoColor=white)
![Dependencies](https://img.shields.io/badge/runtime%20deps-0-40c057)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

<img src="docs/office-day.png" alt="Pixel Office by day: Otto waits for an approval while explorers deliver their reports and the rest of the team is on a break" width="900">

</div>

---

## Contents

- [Features](#-features)
- [Changes in this fork](#-changes-in-this-fork)
- [Screenshots](#-screenshots)
- [Quick start](#-quick-start)
- [Installation](#-installation)
- [Configuration](#-configuration)
- [Using the UI](#-using-the-ui)
- [The office](#-the-office)
- [Approvals & security](#-approvals--security)
- [How it works](#-how-it-works)
- [Troubleshooting](#-troubleshooting)
- [Limitations](#-limitations)
- [Development](#-development)
- [Changelog](#-changelog)
- [Licenses](#-licenses)

## ✨ Features

| | |
|---|---|
| 👥 **A permanent team with names** | Otto (boss), Ella & Emil (explorers), Lotte (librarian), Orla (oracle), Fritz & Frieda (fixers), Dani (designer), Rita (reviewer) – each with their own desk. When a team is busy, a temp walks in and works on a laptop. |
| 📄 **Paperwork** | Pick up the assignment from the boss's outbox → work on it at the desk (every file edit adds a page to the stack) → bring the report back to the inbox. |
| 💬 **Live speech bubbles** | The current tool with a pixel icon (read, edit, bash, grep, web, task …), streamed text and reasoning. Monitors show code, a terminal or a browser. |
| ☕ **Breaks** | Off-duty staff grab a coffee, watch TV, chill on a beanbag, play arcade games or ping-pong, check their phone, browse the web or pet the office cat. |
| ✋ **Approvals in the UI** | Answer permission requests with *Allow once / Always allow / Reject* and stop running agents. |
| 💬 **Send orders from the office** | Type a follow-up for any running agent, or start one of the configured agents that has no session yet – the whole team is listed up front. |
| 📜 **Full conversations** | Read the complete final answer of the orchestrator and every subagent, plus your own prompts, right in the panel – no more switching to opencode to see the rest. |
| 🔔 **Alerts** | Browser notifications for approvals, questions and failures (and stuck agents), plus a pending-count tab title. Optional chime; one click to enable. |
| ❓ **Full questions** | Every question, option and description is shown once; answers are sent in order and **Send answers** stays disabled until every question is answered. Hosts without a question API offer copy actions. |
| 📥 **Queued orders & control log** | See the prompts the host has accepted but not delivered, stop a run and send the next order in one click, approve all pending permissions, and inspect every control the UI sent. |
| 📊 **Usage & budget** | Tokens and cost for the current room and all rooms, including recently finished subagents from the retained history, with an optional USD budget warning. |
| 🔎 **Search, filters & pins** | Search rooms and agents, filter by waiting/failed/busy, and pin a room so *Follow* stays on it. |
| 🛠 **Session actions** | Rename a session inline or delete it behind a two-click confirmation. |
| 👁 **Read-only viewer token** | Share a wall display or phone view that can see everything but cannot approve, stop or send. |
| 🧭 **Compact session switcher** | Only the current session is shown; a ▾ menu lists the others on desktop and mobile. A green square marks a working session next to the name and in the menu. On mobile the header keeps the logo + switcher and every other control lives in an **Options** section of the same menu. |
| 🛗 **Mobile floor bar** | Above the office on phones: the old elevator plate (elevator glyph, floor and project) opens the building view; the in-canvas badge is hidden on small screens. |
| 🌐 **English & Spanish** | Set `locale` (or `?lang=es`) for the whole UI; canvas art stays as set dressing. |
| 🎨 **High contrast** | The 🎨 button switches the panel/header to a high-contrast palette and remembers it. |
| 📈 **Prometheus metrics** | Optional `/metrics` with clients, rooms, agents, waiting, errors, control counters and SSE drops. |
| 🔎 **Needs attention** | One queue across all rooms: approvals and questions, unresolved failures and agents with no activity for 10 minutes. |
| 🧵 **Threads & timeline** | Who delegated to whom, plus working / waiting / retrying / idle / failed intervals with work and wait totals. |
| 🏢 **Building** | One floor per project folder, one office per session, an elevator in between. |
| 🌙 **Day & night** | Follows your local time; at night lit by monitors, lamps and a crystal ball. |
| 📱 **Anywhere** | Desktop and phone, local or across your LAN/Tailscale (with a token). |
| 📦 **One file** | A single self-contained `pixel-office.js` with zero runtime dependencies – no assets, CDNs or external calls. |

## 🍴 Changes in this fork

Fork of [`gingerthighs/opencode-pixel-office`](https://github.com/gingerthighs/opencode-pixel-office) at `v0.1.0`.
Version `0.4.2` focuses on opencode **2.4.x** (the V2 plugin host), whose event names and APIs differ from the
1.x events the original adapter expected.

### Fixed

- **Approvals cover both V2 permission shapes.** `permission.asked` / `permission.replied` were mapped, but opencode
  2.4.x can also emit `permission.v2.asked` / `permission.v2.replied` with `action` + `resources` instead of
  `permission` + `patterns`. Both shapes now reach the UI, and *Allow once / Always allow / Reject* are sent to
  `ctx.permission.reply` with the exact fields the host validates (`sessionID`, `requestID`, `decision`).
- **Questions are detected.** The V2 host emits `question.asked` / `question.replied` / `question.rejected`
  (and `question.v2.*`); the adapter previously looked for `form.*` events and never saw them. Questions now appear
  in *Needs attention* and in the agent panel with their options.
- **Malformed control/ingest bodies return `400`.** `/api/control` and `/api/ingest` no longer answer `500` (and do
  not invoke the controller) when the JSON is broken or the action is invalid.
- **Configured agents show up after startup.** opencode discovers `agent/*.md` files asynchronously, so the first
  `agent.list()` only contains built-ins. The plugin retries the lookup, and a `team` op updates connected clients
  without a reload.
- **The demo answers orders.** `scripts/mock.ts` now creates or continues a session when you send an order, instead
  of reporting an interrupt error.
- **Compact navigation.** The current session is the only one shown; a dropdown lists the rest. On mobile the header keeps just the logo and the switcher, with every option moved into the same menu, and a floor bar above the office replaces the in-canvas elevator badge.
- **Full question prompts.** The mapper/store now keep every `QuestionOption.description`, every question in
  `questions[]`, `multiple` and `custom`; the panel renders each option once, shows all questions and descriptions,
  and blocks **Send answers** until every question has a selection. Answers are sent in question order; hosts
  without `question.reply` get copy buttons for the terminal.
- **Approvals across opencode processes.** A process that only saw a session in the startup listing no longer claims
  its control route; the process that forwards live events takes ownership, so a permission reply reaches the host
  that holds the request. A *Permission request not found* answer clears the stale ask instead of leaving the agent
  blocked, and control errors are shown cleanly. Pending permissions are also re-read from the host on startup,
  so a reload does not hide an approval.

### Added

- **Send orders from the browser.** A composer in the agent panel sends a follow-up to the **selected session**
  (`ctx.session.prompt`), and the new **Team** section starts a configured agent that has no session yet: the host
  creates the session with `ctx.session.create` and then prompts it. The request is fire-and-forget, so the UI does
  not hang until the model finishes; drafts survive panel re-renders and the result is shown inline.
- **Control routing for agent-addressed prompts.** `POST /api/control` accepts
  `{ action: "prompt", agent, text }` (no session yet) in addition to `{ action: "prompt", sessionID, text }`;
  the office hub forwards session-bound prompts to the opencode process that owns the session.
- **Full team roster before the first run.** `/api/state` and the SSE snapshot carry the configured agents
  (`team`), and the panel lists everyone who has no active session under **Team** – click one to inspect it and
  send the first order.
- **Tests.** `npm test` now covers the V2 question/permission shapes, agent prompts and routing, the hardened JSON
  endpoints, the team snapshot, both composer paths, the conversation cache/API, notifications, agent styles,
  the order queue, batch approvals, the control log, the rate limit, viewer roles, usage, filters, session
  actions, i18n, metrics, persisted history, multi-process control routing and the full question UI:
  **115 unit tests**, plus **10 Playwright E2E** checks (approvals, queue, conversations,
  viewer, mobile, high contrast, Spanish UI and a visual baseline).
- **Full conversations.** The agent panel shows every user prompt and the complete replies under
  *Conversation* (`GET /api/transcript`), with the final answer marked. The live snapshot stays small and the store
  keeps up to 200 messages / 120k characters per agent. V2 user prompts are taken from `session.inbox.enqueued`
  (or `session.next.prompted` where available), so they are recorded too.
- **Alerts and accessibility.** Browser notifications for approvals, questions, failures and stuck
  agents with a pending-count tab title and an optional chime; `Enter`/`Shift+Enter`, `Esc`, focus rings,
  `aria-current`/live regions, `prefers-reduced-motion`, and a mobile pass (sticky header, larger tap targets,
  detail-first layout).
- **Question answers (forward-compatible).** A new `question` control, a capability flag and option
  buttons with multi-select and *Reject*. The current opencode 2.4.x plugin API has no `question.reply`, so the
  panel falls back to copy buttons and keeps the terminal path.
- **Configured agents at real desks.** An `agents` map in `pixel-office.json` gives each custom agent
  a zone/desk, label, shirt and accessory; their sessions bind to those people instead of appearing as temps, and
  unused fictional staff step aside when a zone is full.

- **Persisted activity history.** The timeline survives restarts: closed intervals (agent/room titles, folders,
  states, timestamps and token/cost totals only) are mirrored to a mode-600 file, capped at 7 days / 10 MB, and loaded on the next
  start. Titles are chosen by opencode and can echo your prompt.
  Disable it with `persistHistory: false`. Prompts, commands and tool data are never written.
- **Usage, filters, pins and session actions.** Per-room/all-room token and cost totals with an
  optional budget warning; search, waiting/failed/busy filters and a pinned room for *Follow*; inline rename and
  two-click delete; plus a read-only `viewerToken` that can never control the office.

### Still from upstream

- Question *answers* need `question.reply`. The current 2.4.x plugin API only exposes permission replies; the fork
  already ships the control and UI for hosts that add it, with a copy fallback until then.
- History, conversations, queued orders and the control log are in memory and are lost when opencode restarts or
  the plugin hot-reloads.
- Queued prompts can be listed but not cancelled: the plugin host exposes no cancel API (the HTTP inbox endpoint
  is not available to plugins yet).
- Archiving a session is not exposed by the plugin API yet; rename and delete are.

Upstream project, issues and original documentation:
[gingerthighs/opencode-pixel-office](https://github.com/gingerthighs/opencode-pixel-office).

## 📸 Screenshots

<table>
  <tr>
    <td width="66%"><img src="docs/office-night.png" alt="Night view with the timeline and the needs-attention queue"></td>
    <td width="34%" rowspan="2"><img src="docs/mobile.png" alt="Phone view"></td>
  </tr>
  <tr>
    <td><img src="docs/building.png" alt="Building view with one floor per project"></td>
  </tr>
  <tr>
    <td><sub>At night with the timeline and a pending approval in <i>Needs attention</i> · below: the building with one floor per project</sub></td>
    <td><sub>Phone view</sub></td>
  </tr>
</table>

## ⚡ Quick start

```bash
git clone https://github.com/ElRichi-SA/opencode-pixel-office.git
cd opencode-pixel-office
./install.sh          # Windows: .\install.ps1
```

Start opencode, run a task, open **http://127.0.0.1:4777/**.

Just want to look around first? `npm install && npm run mock` plays a demo scenario without opencode.

## 🚀 Installation

### Requirements

| | |
|---|---|
| **opencode** | 1.x or 2.x. Works with plain opencode; shines with [oh-my-opencode](https://github.com/code-yeongyu/oh-my-opencode) or oh-my-opencode-slim, which spawn subagents. |
| **Node.js ≥ 22.18** | Only to **build** the plugin (it runs TypeScript directly). At runtime the plugin uses opencode's own runtime. |
| **Browser** | Any current desktop or mobile browser. |

### Install script

<details open>
<summary><b>🍎 macOS · 🐧 Linux · WSL</b></summary>

```bash
./install.sh
```
</details>

<details open>
<summary><b>🪟 Windows (PowerShell)</b></summary>

```powershell
.\install.ps1
```

If the execution policy blocks the script:

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```
</details>

The script installs the build dependencies, builds `dist/pixel-office.js` and copies it to
`~/.config/opencode/plugins/` (Windows: `%USERPROFILE%\.config\opencode\plugins\`). opencode 2.x picks it up while
running; with 1.x restart opencode once.

| Option | Effect |
|---|---|
| `--host 0.0.0.0` | make it reachable on your LAN / via Tailscale |
| `--token auto` | require a token (generated and printed) – always use it together with `0.0.0.0` |
| `--port 4800` | use a different port (default `4777`) |
| `--project <dir>` | install for one project only (`<dir>/.opencode/plugins`) |
| `--skip-build` | use the existing `dist/pixel-office.js` |
| `--uninstall [--purge]` | remove the plugin (`--purge` also deletes `pixel-office.json`) |

Options for host, port and token are saved to `pixel-office.json` and kept on later runs. Example for a server on
your home network:

```bash
./install.sh --host 0.0.0.0 --token auto
```

### Update

```bash
git pull
./install.sh          # Windows: .\install.ps1
```

opencode 2.x hot-reloads the new file; open browser tabs reconnect on their own.

Tagged releases on GitHub attach the built `pixel-office.js` and a SHA-256 checksum. If you install from a release
instead of building, verify it first:

```bash
sha256sum -c pixel-office.js.sha256   # macOS: shasum -a 256 -c ...
```

CI runs the unit suite on Node 22/24 across Linux and Windows plus a Playwright E2E job for every push; macOS
runs on a separate weekly workflow so runner capacity cannot block releases.

### Uninstall

```bash
./install.sh --uninstall --purge
```

<details>
<summary>Manual installation (no Node.js needed with the release file)</summary>

Download `pixel-office.js` from the [latest release](https://github.com/ElRichi-SA/opencode-pixel-office/releases/latest)
and copy it to `~/.config/opencode/plugins/`. Settings go into `~/.config/opencode/pixel-office.json` (see
[Configuration](#-configuration)). Or build it yourself:

```bash
npm ci && npm run build
cp dist/pixel-office.js ~/.config/opencode/plugins/pixel-office.js
```
</details>

## 🔧 Configuration

Settings are read in this order (first one wins):

1. Environment variables of the opencode process
2. Plugin options, when the plugin is listed in `opencode.json`: `"plugin": [["<path or package>", { "port": 4777 }]]`
3. `~/.config/opencode/pixel-office.json` – written by the installer
4. Defaults

| Setting | Env variable | Default | |
|---|---|---|---|
| `port` | `PIXEL_OFFICE_PORT` | `4777` | |
| `host` | `PIXEL_OFFICE_HOST` | `127.0.0.1` | `0.0.0.0` for LAN / Tailscale |
| `token` | `PIXEL_OFFICE_TOKEN` | – | open the URL once with `?token=…`, the browser keeps it in a cookie |
| `allowedHosts` | `PIXEL_OFFICE_ALLOWED_HOSTS` | `[]` | host names allowed without a token (e.g. `box.tail1234.ts.net`); `localhost` and IP addresses always work. Env: comma-separated |
| `debug` | `PIXEL_OFFICE_DEBUG` | `false` | write event samples to `pixel-office-events.jsonl` for diagnosis (see [Troubleshooting](#-troubleshooting)) |
| `viewerToken` | `PIXEL_OFFICE_VIEWER_TOKEN` | – | read-only token (requires `token`); viewers can read but every control is rejected |
| `budget` | `PIXEL_OFFICE_BUDGET` | – | optional USD budget; the usage panel only warns, it never stops an agent |
| `locale` | `PIXEL_OFFICE_LOCALE` | `en` | UI language: `en` or `es` (or append `?lang=es` to the URL) |
| `metrics` | `PIXEL_OFFICE_METRICS` | `false` | expose Prometheus metrics at `/metrics` (same auth as the rest of the UI) |
| `persistHistory` | `PIXEL_OFFICE_PERSIST` | `true` | keep activity history across restarts (metadata only); set `0`/`false` to disable |
| `agents` | – | – | per-agent desk and look: `{ "zone": "workbench", "label": "Backend", "shirt": "#68a063", "acc": "hardhat", "accColor": "#fcc419" }` |

```json
{ "port": 4777, "host": "0.0.0.0", "token": "your-secret-token" }
```

### Custom agents at their own desks

By default only the nine fictional staff have desks; unknown agents (for example your own `jefe-oficina` or
`backend-dev`) arrive as temps. Map them in `pixel-office.json` and they get a real desk, a label and a look:

```json
{
  "agents": {
    "jefe-oficina": { "zone": "boss", "label": "Jefe", "acc": "crown", "accColor": "#ffd43b" },
    "backend-dev": { "zone": "workbench", "label": "Backend", "shirt": "#68a063", "acc": "hardhat" },
    "frontend-dev": { "zone": "studio", "label": "Frontend", "shirt": "#ff6b9d", "acc": "beret" },
    "qa-tester": { "zone": "library", "label": "QA", "acc": "headset" }
  }
}
```

- `zone`: `boss`, `library`, `oracle`, `studio`, `workbench`, `review` or `open`. Desks are limited (boss 1,
  oracle 1, review 1, studio 1, workbench 2, library 3), so at most one agent per desk; extras become temps.
- `label`, `shirt`, `acc` (`crown`, `cap`, `glasses`, `hardhat`, `beret`, `wizard`, `visor`, `headset`, `none`)
  and `accColor` are optional and cosmetic. Invalid values are ignored instead of breaking the office.
- Configured agents take their desks before the fictional staff. If a zone is full, the unused staff member
  steps aside instead of standing on top of someone.
- The main session of a room sits at the configured `boss` desk (or its own configured desk); subagents go to
  the desk mapped to their agent name.

> [!TIP]
> opencode 2.x starts a **background service** (`opencode serve --service`) that loads the plugins. Environment
> variables you set after it started never reach it – that is what `pixel-office.json` is for.

## 🖱 Using the UI

| Control | What it does |
|---|---|
| **Session switcher** | Shows only the current session; a ▾ menu lists the others (desktop and mobile). Rooms idle for more than two hours are hidden unless **All** is on. |
| **Options (mobile)** | Inside the session menu: alerts, contrast, building, search, filter, pin, threads/timeline/follow/all and the connection state. |
| **Floor bar (mobile)** | Above the office: floor number and project; tap to open or leave the building view. The elevator badge inside the canvas is hidden on phones. |
| **Needs attention** | Queue across all rooms. Click an entry to jump to the room and open the details. |
| **▤ Building** | Overview with one floor per project folder; click an office to ride the elevator there. |
| **Threads** | Lines from the boss to everyone working on one of their assignments. |
| **Timeline** | Activity per agent below the office, with 15-, 60- or 120-minute windows. |
| **Follow** | Stay on the current room while it's busy, then jump to the most recently active busy room. |
| **All** | Also show rooms that went quiet. |
| **Panel** | Click a person, desk or row for the activity feed, todos, edited files, tokens, controls, a composer to send the next order and the full conversation. |

URL parameters for links or a second screen: `?time=day|night`, `?threads=1`, `?timeline=1`, `?follow=0`,
`?view=building`.

### Needs attention

Ordered by urgency – approvals and questions first, then unresolved failures, then busy agents with no observed
activity for 10 minutes – and oldest first within each group. "No activity" only means no events arrived; it does
not prove an agent is stuck. New activity clears an entry, a new run clears a failure. While the browser is
disconnected a warning is shown and the inactivity check pauses. On phones the queue starts collapsed.

### Timeline and history

The timeline shows what the server **observed**: history starts when a session is first seen, earlier work is not
guessed. Finished agents leave the office after 60 seconds but stay in the timeline; click their row for read-only
details.

History is kept **for two hours in memory** (up to 1,000 finished sessions and 10,000 intervals, oldest first out;
the UI marks truncated history). It is also mirrored to
`~/.local/share/opencode/pixel-office/history.jsonl` so a restart keeps the timeline within that window. Only agent
names/titles, room titles/folders, states, timestamps and token/cost totals are written – **never prompts,
commands or tool data**.
Session titles are assigned by opencode and can echo your prompt, so they appear as titles; disable persistence if
that matters.
The file is mode `600`, keeps up to 7 days / 10 MB, and persistence can be disabled with
`"persistHistory": false` (or `PIXEL_OFFICE_PERSIST=0`). Conversations, queues and the control log stay in memory.

### Orders and the team

- **A session that is already running:** select the agent row, type in the composer and press **Send order**. The
  prompt is sent to that session (`ctx.session.prompt`) and the run continues in the same room.
- **Agents without a session:** the **Team** section lists every configured agent that is not running (hidden
  helpers such as `compaction`/`title` are excluded). Select one, send an order and the host creates the session
  for that agent before prompting it.
- Orders are fire-and-forget: the button reports *order sent* as soon as the host accepts it, and the answer shows
  up in the room like any other run. Failed sends are shown inline.
- **Questions:** all questions are shown, each with its options and descriptions. Pick one (or several when the
  question allows it) for every question; **Send answers** stays disabled until all have an answer and sends them in
  order. On hosts without a question API, select answers per question and use **Insert into message** to append them
  to the order composer, or **Copy answers** for the terminal. A normal message may not unblock the host's question;
  answering in the terminal is still the reliable path until opencode exposes `question.reply`.
- **Queued orders:** prompts the host accepted while the agent was busy appear under *Queued orders* with their
  delivery mode (`steer`/`queue`) until the host delivers them. **Stop & send** interrupts the current run and
  sends the composed order. Cancelling a queued prompt is not exposed by the plugin API.
- **Batch approvals:** the assignments header shows *Approve all (n)* when the room has pending permissions; the
  first click arms it, the second answers each with *Allow once*.
- **Control log:** every control the UI sends (approval, stop, order, answer, rate limit) is recorded in memory by
  the hub and listed under *Control log* with time, target, decision and errors. The log never stores prompt text.

### Search, filters and pins

The header has a search box, a status filter (*all / waiting / failed / busy*) and a **Pin** button. Search matches
room titles, project folders, agent names and session titles; the status filter keeps rooms that contain at least
one matching agent, and matching subagents keep their parent rows so the tree stays readable. A pinned room wins
over *Follow*'s "most recently busy" choice until you unpin it or pick another room.

### Session actions

Select an agent to get **Rename** (inline input with Save/Cancel) and **Delete** (armed on the first click, removed
on the second) in the detail header. Deleting a root session removes its room; archived sessions are read-only.

### Usage and budget

The **Usage** section shows tokens and cost for the current room, the same totals for all rooms, and the top agents
by cost. Finished subagents stay in the totals through the two-hour history, so a completed child no longer makes
the panel fall back to the orchestrator's usage. Live sessions also restore their cumulative usage from opencode's
session listing at startup, so a reload does not reset the totals to zero. Set `"budget": 1.5` in `pixel-office.json` (USD) to get an *exceeded* warning; it is informational only.

### Conversation

Select an agent and the panel shows its **Conversation** under the stats: the user prompts and the agent's
replies in full, not the 90-character bubble snippet. Long answers scroll inside the panel, the last assistant
message is marked *final*, and the list follows new output while you are at the bottom.

The text is fetched per agent from `GET /api/transcript?id=…`, so the live snapshot and the SSE stream stay
small. The plugin keeps at most 200 messages / 120k characters per agent and drops the oldest ones (the panel
says so). Conversations start when the plugin starts: sessions that ran before the install show only new
output. Only text and reasoning are stored; tool inputs and outputs are not.

### Alerts

The **🔔 Alerts** button in the header enables browser notifications. The browser asks for permission only when
you click it, never on load, and the button cycles **off → alerts → alerts + sound**. Each approval, question,
failure and busy agent with no activity for 10 minutes sends one notification; repeats are deduplicated and
nothing that was already pending when the page opened pops up. The tab title shows the pending count
(`(2) Pixel Office`) even with alerts off.

Notifications only appear while the page is in the background. Browsers require a secure context, so on a LAN
`http://` address the button is disabled — use `localhost`, HTTPS or Tailscale.

### Keyboard and reduced motion

- `Tab` moves through rooms, agents and the composer; `Enter` sends an order and `Shift+Enter` inserts a newline;
  `Esc` clears the selection when you are not typing.
- Visible focus rings, `aria-current` on the selected room/agent, live regions for control feedback and the
  attention count, and labels on the composer and conversation.
- `prefers-reduced-motion` disables the blinking indicators and CSS transitions, and characters teleport to
  their destination instead of walking.
- On phones the header stays visible, tap targets grow, the composer uses 16px text (no iOS zoom) and the
  selected agent's detail moves to the top of the panel.

## 🗺 The office

```
┌──────────┬────────┬────────┬──────────────────┐
│   BOSS   │ ORACLE │ REVIEW │     LIBRARY      │
│   Otto   │  Orla  │  Rita  │ Ella·Emil·Lotte  │
├──────────┴────────┴────────┴──────────────────┤
│                    HALLWAY                    │
├───────────┬─────────────┬──┬──────────────────┤
│  STUDIO   │  WORKSHOP   │  │      TEMPS       │
│   Dani    │ Fritz·Frieda│  │    (laptops)     │
├───────────┼─────────────┤  ├──────────────────┤
│   CAT     │    GAME     │  │      LOUNGE      │
│  CORNER   │    ROOM     │  │ TV·sofa·kitchen  │
└───────────┴─────────────┴──┴──────────────────┘
                        entrance
```

| Agent (opencode / oh-my-opencode) | Team | Room |
|---|---|---|
| `orchestrator`, `sisyphus`, `atlas`, `hephaestus`, `prometheus`, `build`, `plan` | Boss | Boss office |
| `explorer`, `explore`, `general` | Explorer | Library |
| `librarian` | Librarian | Library |
| `oracle`, `metis`, `momus`, `council` | Oracle | Oracle room |
| `fixer`, `sisyphus-junior` | Fixer | Workshop |
| `designer`, `frontend-ui-ux-engineer`, `multimodal-looker`, `document-writer` | Designer | Studio |
| `reviewer`, `observer` | Reviewer | Review |
| anything else, or when the team is busy | Temp | Temps room |

Otto always takes the main session of a room. Subagents go to the matching free team member.

## 🔐 Approvals & security

> [!IMPORTANT]
> The UI shows prompts, file names and commands. By default it only listens on **`127.0.0.1`**. If you bind to
> `0.0.0.0`, always set a `token` (or only expose it through Tailscale/a VPN).

- **DNS-rebinding protection:** without a token the server only answers requests for `localhost`, IP addresses and
  names in `allowedHosts`. A malicious page that points its own domain at `127.0.0.1` gets `421`.
- **Controls** (approvals, stop, orders) go through `POST /api/control` and need:
  - a per-process nonce from the same-origin capabilities endpoint (refreshed after reconnects),
  - without a token: a loopback bind and a `localhost` Host header,
  - over the network: the token.
- **Event forwarding** (`POST /api/ingest`, between opencode processes) needs a custom header that browsers can't
  send cross-site, because the CORS preflight is never approved.
- **Conversations** (`GET /api/transcript`) contain your prompts and the full model output. Anyone who can open the
  UI (token or loopback cookie) can read them; keep the token private and prefer Tailscale over a public port.
- **Forwarded controls** go back to the process that owns the session through a private loopback listener with a
  random per-process token. Its credentials never appear in UI snapshots.
- **Rate limit:** `/api/control` allows 30 requests per 10 seconds per client and answers `429` with `Retry-After`
  beyond that. The control log is kept in memory (200 entries) and disappears when the plugin restarts.
- **Viewer token:** when `viewerToken` is set, that token can read the office, conversations and control log but
  every mutating route returns `403`; only `token` can approve, stop, prompt or delete. The cookie keeps whichever
  token was used, so a viewer link never upgrades itself.
- **Token file:** the installer writes `pixel-office.json` with mode `600` (readable by you only).
- **No third parties:** the font is embedded and the page loads nothing from other servers (strict CSP).
- **Debug sampling** is off by default (see [Troubleshooting](#-troubleshooting)).

Found a security issue? Please report it privately via
[GitHub security advisories](https://github.com/ElRichi-SA/opencode-pixel-office/security/advisories/new)
instead of opening a public issue. Issues inherited from upstream can also be reported to
[gingerthighs/opencode-pixel-office](https://github.com/gingerthighs/opencode-pixel-office/issues).

## 🧩 How it works

```mermaid
flowchart LR
  subgraph opencode["opencode process"]
    E["Event bus<br/>session · tool · text · usage"] --> P["pixel-office.js<br/>store (reducer)"]
    T["Tool hooks<br/>execute.before/after"] --> P
    P --> S["HTTP + SSE<br/>:4777"]
  end
  S -- "snapshot + diff ops" --> B["Browser<br/>canvas office + panel"]
  B -- "POST /api/control<br/>(approve, stop)" --> S
  S -. "permission reply<br/>session interrupt" .-> opencode
```

- **One file, zero dependencies:** `build.ts` bundles the UI, the font and the server with esbuild into
  `dist/pixel-office.js`. The server uses `node:http`, which works in Bun and Node.
- **opencode 1.x and 2.x:** classic hooks (`server` → `event`) and the new `setup(ctx)` API; `src/v2.ts` translates
  v2 events (`session.execution.*`, `session.tool.*`, `session.text/reasoning.*`, `form.*` …).
- **Subagents** are child sessions with a `parentID`; sessions revived via `task_revive` are looked up once with
  `ctx.session.get`.
- **Several opencode processes:** the first one owns the port, the others forward their events via
  `POST /api/ingest`. Failed batches retry in order with bounded backoff (backlog of up to 5,000 events). Approvals
  and stop requests are routed back to the process that owns the session.
- **Hot reload:** when the plugin file changes, the new version takes over from the old server.

## 🩺 Troubleshooting

<details>
<summary><b>The page doesn't load</b></summary>

- Is opencode running? opencode unloads plugins when no instance has been active for a while – opening the CLI is
  enough.
- Check the log: search `~/.local/share/opencode/log/` for `pixel-office` (e.g. "failed to load plugin" or
  "Port … is taken").
</details>

<details>
<summary><b>"Host not allowed" (421)</b></summary>

You opened the UI through a host name without a token. Use `localhost`/the IP address, add the name to
`allowedHosts`, or set a `token`.
</details>

<details>
<summary><b>"Token required"</b></summary>

Open the URL once with `?token=<your token>`; the browser stores it in a cookie. The installer prints the full URL,
and the token is in `~/.config/opencode/pixel-office.json`.
</details>

<details>
<summary><b>Approve / Stop buttons are missing</b></summary>

Controls only work on a loopback bind opened via `localhost`/`127.0.0.1`, or with a token. The panel shows the reason
("Controls off: …"). Questions (pick an option) are always answered in the terminal.
</details>

<details>
<summary><b>Port already in use</b></summary>

Another opencode process already owns the port – that's intended, events are forwarded there. For a different
port: `./install.sh --port 4800`.
</details>

<details>
<summary><b>Settings don't apply</b></summary>

Use `pixel-office.json` instead of environment variables (`./install.sh --host … --token …`). opencode's background
service doesn't see variables set after it started.
</details>

<details>
<summary><b>Inspecting events</b></summary>

With `PIXEL_OFFICE_DEBUG=1` (or `"debug": true` in `pixel-office.json`) the first samples of each event type are
written to `~/.local/share/opencode/log/pixel-office-events.jsonl`. Texts are shortened but still contain snippets
of prompts and commands – so this is off by default, the file is readable by you only and capped at 256 KB.
</details>

## 🚧 Limitations

- **Questions** (an agent asking you to pick one or more options) are fully displayed, including every question and
  option description. Answering from the panel needs the opencode host's question API; the current 2.4.x plugin API
  does not expose it, so the panel offers copy buttons and the request stays in the terminal.
- **Activity history** survives restarts (metadata only, 2-hour timeline window); conversations, queues and the
  control log are still in memory and are lost on restart.
- **Queued prompts** are listed but cannot be cancelled from the panel: the plugin host exposes no cancel API.
- **Early history:** sessions that ran before the plugin loaded show up, but their past activity is unknown.
- **Not on npm yet** – use the install scripts or the file from the releases page.

## ⚡ Performance

- **SSE batching:** ops are queued for 50 ms and replaceable ops (agent, room, history, team) are coalesced, so a
  burst of streaming updates becomes one frame instead of dozens. Feed and delegate ops are always kept in order.
- **Backpressure:** a client with more than 512 KB buffered is skipped until it drains, then receives a fresh
  snapshot instead of a growing backlog.
- **Size budget:** the built plugin must stay under 1.5 MB raw / 400 KB gzip (`test/size.test.ts`); the current
  build is well below both.
- **Deterministic canvas:** `?still=1` freezes time and walking for screenshot tests.
- **Metrics:** with `metrics: true`, `GET /metrics` reports `pixel_office_clients`, `rooms`, `agents`, `waiting`,
  `errors`, `controls_total{result}`, `rate_limited_total` and `sse_dropped_total` in Prometheus format.
- **High contrast:** the 🎨 toggle sets `data-theme="contrast"` and persists in `localStorage`; the canvas art keeps
  its palette.

## 🛠 Development

```bash
npm install
npm run mock        # demo without opencode: http://127.0.0.1:4777 (MOCK_SPEED=1 for fast, PIXEL_OFFICE_PORT to change)
npm test            # builds first; reducer, adapters, forwarding, controls, activity, UI, server protection
npm run test:e2e    # Playwright against a deterministic fixture (install browsers once)
npm run test:e2e:update  # regenerate the frozen-canvas baseline

npm run typecheck
npm run build       # → dist/pixel-office.js
```

Bug reports and pull requests are welcome. Please run `npm test` and `npm run typecheck` before opening a PR.

<details>
<summary>Project layout</summary>

```
src/
  plugin.ts    plugin entry (default export { id, server, setup }), singleton, host adapters
  instance.ts  session ownership, snapshots, forwarding retries, control routing
  store.ts     pure reducer: opencode events → UI ops, activity history
  v2.ts        opencode 2.x adapter: v2 events + tool hooks → v1 events
  server.ts    node:http – /, /app.js, /api/state, /api/events (SSE), /api/ingest, /api/control, /api/caps
  config.ts    env / options / pixel-office.json
web/
  office.ts      floor plan, walls, furniture, lights, pathfinding
  characters.ts  staff (assignment workflow, breaks) + the office cat
  scene.ts       rendering, staffing, threads, building, overlays
  controls.ts    capabilities, nonce, control requests
  activity.ts    interval clipping, totals, attention ordering
  attention.ts   attention queue and connection warning
  dom.ts         stable panel/queue/timeline updates
  panel.ts · timeline.ts · sprites.ts · bubbles.ts · roles.ts · state.ts · main.ts
  fonts/         Pixelify Sans (OFL), inlined at build time
scripts/
  install.ts   cross-platform installer (called by install.sh / install.ps1)
  mock.ts      demo scenario
test/          node:test suites (npm test)
```
</details>

### Releasing

1. Move the changelog entries into the new version section and bump `package.json` (semver).
2. Commit, then `git tag -a vX.Y.Z -m "X.Y.Z"` and `git push origin vX.Y.Z`.
3. The **Release** workflow runs typecheck and the unit suite, builds `dist/pixel-office.js`, writes
   `pixel-office.js.sha256`, attaches both to the GitHub release and uses the changelog from the tag.
4. npm publishing is optional: add an `NPM_TOKEN` repository secret and make sure the package name is available.
   Without it the step is skipped.
5. The **Upstream check** workflow runs weekly and opens one issue when `gingerthighs/opencode-pixel-office` has
   new commits.

## 📝 Changelog

See [CHANGELOG.md](CHANGELOG.md).

## 📜 Licenses

- Code: [MIT](LICENSE) © gingerthighs – original project:
  [gingerthighs/opencode-pixel-office](https://github.com/gingerthighs/opencode-pixel-office).
  Fork maintained by [ElRichi-SA](https://github.com/ElRichi-SA).
- Font: [Pixelify Sans](https://github.com/eifetx/Pixelify-Sans) under the SIL Open Font License 1.1
  (`web/fonts/OFL.txt`).
- All graphics are drawn procedurally in code – no third-party sprites.
- Not affiliated with the opencode or oh-my-opencode projects.
