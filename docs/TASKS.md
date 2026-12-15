# TASKS.md — Phase 4 Checklist Audit & Phase 5 Task Breakdown

## Phase 4: Specification & Plan Audit Checklist

| Area | Requirement Audited | Status | Notes / Mitigations |
|---|---|---|---|
| **Slash Command** | `FLIGHT_OPS_ROLE_IDS` multi-role check; 20 options (<= 25 cap); `cabin_class` choice selector; 4h minimum lead time (`departureUnix >= now + 14400`) | Audited | Normalize `flightNumber` (strip redundant `VS` prefix) and uppercase `depIata`/`arrIata`. |
| **Scheduled Event** | `EntityType.External`, `start = departureUnix*1000`, `end = (departureUnix+7200)*1000`, location `<= 100` chars, strip `<a?:name:id>` emojis | Audited | Preserve Event Format verbatim; strip custom emojis from user-entered fields inside Event description. |
| **Briefing & Thread** | Post Briefing Format in `CHANNEL_BRIEFING_ID`, attach thread, post 4-button Crew Panel inside thread | Audited | Render `None` for empty crew/backup lists. Store `briefingMsgId`, `briefingThreadId`, `crewPanelMsgId`. |
| **Crew Claim & Backup** | Role check per `.env`; prevent duplicate claims; `max = 2` per role -> auto-overflow to `BACKUP`; auto-promote earliest matching `BACKUP` on removal | Audited | Execute inside Firestore transaction to prevent race conditions; sync Briefing + Host DM on every change. |
| **Flight Board & Booking** | Post Flight Board with live count button; check `allowedClasses` & user cabin role (highest eligible); generate `seatCode` & `bookingRef`; DM with `Cancel Booking` button + ephemeral fallback | Audited | Lock booking on `LINK_CLOSED`, `CANCELLED`, `COMPLETED`. Handle Discord error `50007` gracefully. |
| **Canvas Boarding Pass** | `@napi-rs/canvas` `1200x480` PNG with Virgin Atlantic styling, route, passenger, class, seat, ref, terminal, time, aircraft, barcode | Audited | Use system/fallback-safe font stack (`sans-serif`, `monospace`) + verify PNG rendering in unit test. |
| **Host DM Dashboard** | Live embed + 5 buttons (`Edit`, `Set Link`, `Delay/Reschedule`, `Cancel`, `Complete`); Edit via Category Select Menu -> 5-field Modals | Audited | Sync every Host change to Firestore, Event, Briefing, Flight Board, and Host DM. |
| **30s Polling Scheduler** | Single-field Firestore `in` query; concurrency lock; `T-2h`, `T-30m`, `T-0`, `T+10m` link removal | Audited | Zero `setTimeout` timers; zero composite indexes required; handle missing `privateServerLink` safely. |
| **Complete & Cleanup** | Modal pre-filled `Total Pax`, `Flight Rating`, optional `Remarks`; permanent Firestore retention; delete Discord board/thread/briefing/reminder/announcement + end/delete event; post Flight Log; disable Host DM | Audited | Wrap every Discord delete/edit in `try/catch` so already-deleted messages never crash cleanup. |
| **Self-Hosting** | `.env.example`, `deploy-commands.js`, `bot.js`, clean logging, `SIGINT`/`SIGTERM` shutdown | Audited | Validate required `.env` keys on startup with clear error messages. |

---

## Phase 5: Ordered, Dependency-Aware Implementation Tasks

1. **Task 1 — Project Setup, Dependencies & Config Layer**
   - Install `discord.js`, `firebase-admin`, `@napi-rs/canvas`.
   - Configure `tsconfig.bot.json` and `package.json` scripts (`bot:build`, `bot:start`, `deploy`, `test`).
   - Create `.env.example`, `src/bot/types/flight.ts`, `src/bot/utils/logger.ts`, `src/bot/config/env.ts`, and `src/bot/config/firebase.ts`.

2. **Task 2 — Pure Utilities, Permissions & Message Templates**
   - Implement `src/bot/utils/customId.ts` (`<= 100` char builder/parser).
   - Implement `src/bot/utils/permissions.ts` (comma-separated role matching, cabin class mapping & highest-eligible selection).
   - Implement `src/bot/templates/messages.ts` (all 7 verbatim templates, Scheduled Event emoji sanitizer, seat & PNR generators).

3. **Task 3 — `@napi-rs/canvas` Boarding Pass Renderer**
   - Implement `src/bot/canvas/boardingPass.ts` generating `1200x480` Virgin Atlantic PNG boarding passes.

4. **Task 4 — Firestore Persistence & Atomic Transactions**
   - Implement `src/bot/services/flightService.ts` (flight CRUD, atomic crew claim/overflow/backup auto-promotion, atomic booking/seat assignment, cancellation, completion).

5. **Task 5 — Resilient Discord Sync & Cleanup Service**
   - Implement `src/bot/services/discordSyncService.ts` (all `try/catch`-guarded Discord Event, Briefing, Thread, Flight Board, Host DM Dashboard, Update, Flight Log, and Complete cleanup operations).

6. **Task 6 — Persistent 30-Second Polling Scheduler**
   - Implement `src/bot/services/schedulerService.ts` with pure milestone evaluation helper + concurrency-locked 30-second Firestore poller.

7. **Task 7 — `/flight` Slash Command & Command Deployment**
   - Implement `src/bot/commands/flight.ts`, `src/bot/deploy-commands.ts`, and root `deploy-commands.js`.

8. **Task 8 — Persistent `interactionCreate` Router & Handlers**
   - Implement `src/bot/interactions/router.ts`, `crewHandlers.ts`, `bookingHandlers.ts`, and `hostHandlers.ts` (including Category Select + 5-field Edit Modals).

9. **Task 9 — Bot Entrypoint, Graceful Shutdown, Docs & Test Suite**
   - Implement `src/bot/index.ts`, root `bot.js`, `README.md`, and `node:test` verification suites in `src/bot/__tests__/`.
