<div align="center">

# Virgin Atlantic Flight Hosting & Careers Bot

**A production-grade, restart-safe Discord bot for virtual airline flight operations, passenger boarding passes, staff recruitment, and centralized audit logging.**

Built with **Node.js** · **TypeScript** · **discord.js v14** · **Firebase Cloud Firestore** · **@napi-rs/canvas**

[![Node.js](https://img.shields.io/badge/Node.js-20%2B%20LTS%20(min%2018.17)-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![discord.js](https://img.shields.io/badge/discord.js-v14.28-5865F2?logo=discord&logoColor=white)](https://discord.js.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Firebase](https://img.shields.io/badge/Firestore-firebase--admin%2012.7-FFCA28?logo=firebase&logoColor=black)](https://firebase.google.com/docs/firestore)
[![Canvas](https://img.shields.io/badge/%40napi--rs%2Fcanvas-1200%C3%97480%20PNG-D90429)](https://github.com/Brooooooklyn/canvas)
[![Tests](https://img.shields.io/badge/Unit%20Tests-23%20passing-10B981)](#testing--build)

[Quick Start](#quick-start) · [Features](#features) · [Slash Commands](#slash-commands) · [Configuration](#environment-configuration) · [Hosting Guide](./docs/HOSTING_GUIDE.md)

</div>

---

## Boarding Pass Previews

Rendered dynamically in-memory at **`1200 × 480` PNG** using `@napi-rs/canvas` (zero `node-gyp` native build hassle) with automatic cabin-class theming, collision-free seat assignment, and unique `VS####` booking references.

| Upper Class | Premium | Economy |
| :---: | :---: | :---: |
| ![Upper Class Boarding Pass](./public/boarding-pass-upper.png) | ![Premium Boarding Pass](./public/boarding-pass-premium.png) | ![Economy Boarding Pass](./public/boarding-pass-economy.png) |

---

## Features

### Flight Lifecycle Management (`/flight`)
- **Automated Multi-Surface Publishing:** Running `/flight` enforces a 4-hour minimum departure lead time, creates the **Discord Scheduled Event**, posts the **Staff Briefing + Crew Claim Thread**, publishes the public **Flight Board**, and DMs the **Host Control Dashboard**.
- **Crew Claiming & Backup Overflow Queue:** Enforces a **2/2 capacity** per main role (`Flight Deck`, `Cabin Crew`, `Ground Crew`). Extra sign-ups automatically join **Backup Staff** and get **auto-promoted with DM notification** if a main crew member drops out.
- **Role-Aware Passenger Bookings:** Selects the passenger's highest eligible cabin class (`Upper Class` → `Premium` → `Economy`), assigns collision-free seats, generates a unique `VS####` PNR, and delivers the PNG boarding pass via DM (with automatic ephemeral fallback if DMs are closed).
- **Persistent Automated Timeline (30s Firestore Poller):**
  - **`T - 2h`:** Posts the public Flight Reminder.
  - **`T - 30m`:** Pings assigned crew inside the briefing thread and alerts the host if the Private Server Link is missing.
  - **`T - 0`:** Opens Check-In with the Private Server Link (or holds the announcement and urgently DMs the host if no link is set).
  - **`T + 10m`:** Closes the server link, strips the URL from the announcement, and locks Flight Board bookings.
  - **`+24h` after cancellation:** Automatically deletes the public cancellation notice.

### Host DM Control Dashboard
- **Live Editing & Sync:** Edit core flight info, airports, route, cabin classes, amenities, remarks, departure time (supports Unix seconds, `<t:...:F>`, and `+30m` / `+2h` math), or transfer host ownership — every Discord surface updates automatically.
- **Delay / Reschedule Math:** Automatically recalculates timeline flags, clears stale reminder/announcement messages when pushed forward, and publishes the public Flight Update notice.
- **Quick Controls:** `+15m` / `+30m` / `+1h` delays, `+5m` / `+10m` link close extensions, manual Open/Close Check-In, and Force-Sync.
- **Crew & Manifest Tools:** Assign/remove crew (triggering backup promotion), upgrade/downgrade passenger cabins, remove bookings, or re-issue boarding passes.
- **Flight Completion & Cleanup:** Cleans up temporary board, briefing, thread, reminder, announcement, and event artifacts while posting the permanent post-flight summary to `CHANNEL_FLIGHT_LOGS_ID` and preserving Firestore records.

### Careers & Recruitment System (Components V2)
- **Interactive Career Hub (`/careersetup` & `/careeredit`):** Modern Discord **Components V2** panel covering **7 departments** with live Open/Closed toggles persisted in Firestore:
  - **Flight Staff (Default Open):** Flight Deck *(14 Qs)*, Cabin Crew *(12 Qs)*, Ground Crew *(13 Qs)*
  - **Server Operations:** Flight Operator *(15 Qs, Open)*, Media Team *(12 Qs, Open)*, Human Resources *(14 Qs, Closed)*, Public Relations *(14 Qs, Closed)*
- **DM Interview Flow:** Sends an Agreement prompt (`Agree` / `Disagree`), tracks answers one-by-one via regular DMs with a **10-minute per-question expiry timer**, enforces one active session + a **24-hour cooldown** after denials for the same department.
- **Clean Single-Card Review + Markdown Transcript:** Posts **one** clean Components V2 Review Card to `CHANNEL_CAREER_REVIEW_ID` with core metadata, an attached **`application-<appId>.md`** full transcript (zero truncation), and `Accept` / `Deny` buttons.
- **Auto-Created HR Discussion Threads:** Automatically opens a discussion thread on every new application, pings all roles in `CAREER_REVIEW_ROLE_IDS`, and once graded posts the final decision inside the thread before **locking and archiving** it.
- **Automatic Role Assignment & Notifications:** DMs the applicant the acceptance/denial verdict (with reason) and automatically assigns configured `ROLE_CAREER_*_IDS` on acceptance (with hierarchy and permission checks).

### Centralized Audit Logging System (`v1.2`)
- **Dual Persistence:** Every lifecycle milestone writes a sanitized structured document to Firestore **`audit_logs/{logId}`** and (when configured) sends a compact, color-coded **Components V2** card to **`CHANNEL_AUDIT_LOGS_ID`**.
- **Category Color Coding:** `FLIGHT` (Crimson `#D90429`), `BOOKING` (Teal `#0EA5E9`), `CREW` (Gold `#D4AF37`), `CAREER` (Plum `#6F0023`).
- **Full Career Transcript Attachments:** Career milestone logs (`CAREER_SUBMITTED`, `CAREER_ACCEPTED`, `CAREER_DENIED`, or `CAREER_CANCELLED`/`CAREER_EXPIRED` with answers) attach the full **`application-<appId>.md`** file automatically.

### Built for Reliability
- **Restart-Safe Persistence:** Zero in-memory `setTimeout` timers or `MessageComponentCollector` instances. All buttons, select menus, and modals route persistently via structured `customId` strings (`action:subaction:id`).
- **Atomic Firestore Transactions:** Prevents double-bookings, seat collisions, crew over-booking, duplicate career reviews, and race conditions.
- **Graceful Failure Handling:** Every DM send, channel edit/delete, thread lock/archive, scheduled event update, and audit log write is wrapped in `try/catch` so locked DMs or deleted messages never crash the bot.
- **Zero-Friction Deployment:** `bot/` is 100% standalone, pre-compiles cleanly to `bot/compiled/`, auto-builds if compiled output is missing, and auto-syncs guild slash commands on startup.

---

## Slash Commands

| Command | Description | Access |
| :--- | :--- | :--- |
| `/flight` | Publish a new flight, Scheduled Event, Briefing thread, Flight Board, and Host DM Dashboard | `FLIGHT_OPS_ROLE_IDS` |
| `/careersetup [channel]` | Post the Components V2 Careers Hub panel in a server channel | Administrator or `CAREER_ADMIN_ROLE_IDS` |
| `/careeredit <department> <status>` | Toggle any of the 7 departments between **Open** and **Closed** live | Administrator or `CAREER_ADMIN_ROLE_IDS` |

---

## Project Structure

```text
virgin-atlantic/
├── bot/                           # Standalone deployable bot folder (upload ONLY this to your host)
│   ├── .env.example               # Copy to bot/.env and fill in credentials
│   ├── package.json               # Standalone dependencies (Node >= 18.17, TS 5.9, firebase-admin 12.7)
│   ├── package-lock.json          # Locked compatible dependency tree
│   ├── tsconfig.json              # Compiles src/ -> compiled/
│   ├── bot.js                     # Primary entrypoint (npm start / auto-builds if needed)
│   ├── index.js                   # Alias entrypoint for hosts expecting index.js
│   ├── deploy-commands.js         # Manual slash command registration script
│   ├── compiled/                  # Compiled ESM JavaScript output
│   └── src/
│       ├── canvas/                # @napi-rs/canvas 1200x480 boarding pass renderer
│       ├── commands/              # /flight, /careersetup, /careeredit & startup command sync
│       ├── config/                # Env validation, Firebase init & career question banks
│       ├── interactions/          # Persistent button/select/modal/DM routers & handlers
│       ├── services/              # Flight, Career, Audit, Discord sync & 30s Scheduler services
│       ├── templates/             # Flight message templates & Components V2 builders
│       ├── types/                 # TypeScript interfaces & enums
│       ├── utils/                 # Permissions, customId helpers & logger
│       └── __tests__/             # 6 unit test suites (23 tests via node:test)
├── docs/                          # Specs, architecture plans, hosting guide & incident log
│   ├── HOSTING_GUIDE.md           # Step-by-step Discord, Firebase, .env & 24/7 hosting guide
│   ├── DEPLOYMENT_INCIDENT_LOG.md # Dependency pinning & Wispbyte/Pterodactyl notes
│   └── SPEC_*.md / PLAN_*.md / TASKS_*.md / TEST_PLAN_*.md
├── public/                        # Sample rendered boarding pass PNGs & assets
└── src/                           # Lightweight local Vite preview app for inspecting boarding passes
```

---

## Quick Start

> **Important:** To deploy the Discord bot on a VPS, Pterodactyl, or Wispbyte panel, upload **only the `bot/` folder**.

### 1. Configure Environment
```bash
cd bot
cp .env.example .env
```
Open `bot/.env` and fill in your Discord credentials, Firebase Admin service account variables, role IDs, and channel IDs. See **[docs/HOSTING_GUIDE.md](./docs/HOSTING_GUIDE.md)** for exact instructions (including single-line quoting for `FIREBASE_PRIVATE_KEY`).

### 2. Install, Build & Start
```bash
npm install
npm run build
npm run deploy   # Optional — slash commands also auto-sync on startup
npm start
```

### 3. Optional: Run the Boarding Pass Preview UI (from repo root)
```bash
npm install
npm run dev      # Opens local preview server on http://localhost:3000
```

---

## Environment Configuration

All variables are documented in [`bot/.env.example`](./bot/.env.example).

| Group | Variables | Notes |
| :--- | :--- | :--- |
| **Discord Auth** | `DISCORD_TOKEN`, `CLIENT_ID`, `GUILD_ID` | Required |
| **Firebase Admin** | `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Keep private key on one line in double quotes with `\n` |
| **Operations Roles** | `FLIGHT_OPS_ROLE_IDS`, `FLIGHT_DECK_ROLE_IDS`, `CABIN_CREW_ROLE_IDS`, `GROUND_CREW_ROLE_IDS` | Comma-separated Role IDs |
| **Passenger Roles** | `CLASS_UPPER_ROLE_IDS`, `CLASS_PREMIUM_ROLE_IDS`, `CLASS_ECONOMY_ROLE_IDS` | Comma-separated Role IDs |
| **Flight Channels** | `CHANNEL_BRIEFING_ID`, `CHANNEL_FLIGHT_BOARD_ID`, `CHANNEL_REMINDER_ID`, `CHANNEL_FLIGHT_ANNOUNCEMENT_ID`, `CHANNEL_FLIGHT_UPDATES_ID`, `CHANNEL_FLIGHT_LOGS_ID` | Required |
| **Audit Channel** | `CHANNEL_AUDIT_LOGS_ID` | Optional — if blank, events still save to Firestore `audit_logs` |
| **Careers Config** | `CHANNEL_CAREER_REVIEW_ID`, `CHANNEL_SUPPORT_ID`, `CAREER_ADMIN_ROLE_IDS`, `CAREER_REVIEW_ROLE_IDS` | Supports comma-separated Role IDs |
| **Career Media** | `CAREER_BANNER_URL`, `CAREER_FOOTER_URL` | Pre-filled defaults; override anytime |
| **Career Auto-Roles** | `ROLE_CAREER_FLIGHT_DECK_IDS`, `ROLE_CAREER_CABIN_CREW_IDS`, `ROLE_CAREER_GROUND_CREW_IDS`, `ROLE_CAREER_FLIGHT_OPERATOR_IDS`, `ROLE_CAREER_HUMAN_RESOURCES_IDS`, `ROLE_CAREER_PUBLIC_RELATIONS_IDS`, `ROLE_CAREER_MEDIA_TEAM_IDS` | Assigned automatically on Acceptance |
| **Template Defaults** | `ROLE_BRIEFING_PING_ID`, `ROLE_PASSENGER_PING_ID`, `CHANNEL_RULES_ID` | Pre-filled server defaults; override if hosting on a different guild |

---

## Required Discord Intents & Permissions

### Privileged Gateway Intents
Enable both in the **Discord Developer Portal → Bot**:
- **Server Members Intent** (`GuildMembers`)
- **Message Content Intent** (`MessageContent`) *(required for DM career application answers)*

### Bot Permissions
`View Channels` · `Send Messages` · `Send Messages in Threads` · `Create Public Threads` · `Manage Threads` · `Manage Messages` · `Manage Events` · `Embed Links` · `Attach Files` · `Mention Everyone` · `Read Message History` · `Manage Roles` *(bot role must sit above all `ROLE_CAREER_*_IDS`)*

---

## Firestore Collections

Created automatically on first use — no manual setup or composite indexes required:

- `flights/{flightId}` — Flight state, message/thread/event IDs, timeline flags, and final log metrics
  - `crew/{userId}` — Main & backup crew assignments with promotion timestamps
  - `bookings/{userId}` — Passenger cabin class, seat code, and `VS####` booking reference
- `career_panels/{guildId}` — Career Hub message reference and live Open/Closed states
- `career_applications/{appId}` — Application lifecycle state, DM progress, full Q&A answers, review message/thread IDs, and reviewer verdict
- `audit_logs/{logId}` — Centralized, sanitized audit trail for Flight, Booking, Crew, and Career milestones

---

## Testing & Build

Run inside `bot/` (or use root `npm run bot:build` / `npm test`):

```bash
npm run build    # Compiles bot/src -> bot/compiled (TypeScript 5.9)
npm run lint     # Type-checks without emitting files
npm test         # Runs all 23 unit tests across 6 suites using Node's test runner
```

| Test Suite | Coverage |
| :--- | :--- |
| `unit-core.test.ts` | `customId` bounds, role parsing, cabin presets, seat/PNR generation, lead time & time math |
| `unit-templates.test.ts` | Flight message templates, custom emojis, Scheduled Event text, link closure stripping |
| `unit-canvas.test.ts` | `1200×480` PNG boarding pass generation for Upper, Premium, and Economy |
| `unit-flows.test.ts` | Crew 2/2 overflow & auto-promotion, scheduler milestones, delay recalculation, 24h cancel cleanup |
| `unit-careers.test.ts` | 7-department question banks, Career Hub toggles, `.md` transcripts, 1-card review & HR thread helpers |
| `unit-audit.test.ts` | Components V2 audit card colors & char caps, `.md` attachments, Firestore `undefined` sanitization |

