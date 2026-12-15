# PLAN.md — Architecture & Technical Design (Phase 3)

## 1. Exact Folder Structure
Pure Node.js v20+ ESM runtime compiled cleanly from TypeScript (`src/bot/**/*.ts` -> `dist-bot/`), with zero-config root JS entrypoints (`bot.js`, `deploy-commands.js`) for straightforward self-hosting:

```text
/
├── .env.example                 # Complete environment variable template
├── package.json                 # Scripts: deploy, bot:build, bot:start, lint, test
├── tsconfig.bot.json            # NodeNext ESM TypeScript compiler config for src/bot
├── bot.js                       # Self-hosting entrypoint (`node bot.js`)
├── deploy-commands.js           # Slash command registrar (`node deploy-commands.js`)
├── SPEC.md                      # Locked functional & template specification
├── PLAN.md                      # Architecture & design plan
└── src/bot/
    ├── index.ts                 # Client init, Firestore init, 30s scheduler, graceful shutdown
    ├── deploy-commands.ts       # Discord REST v10 /flight slash command registration
    ├── config/
    │   ├── env.ts               # .env loader, comma-separated role parsing, template ID defaults
    │   └── firebase.ts          # firebase-admin singleton initialized purely from .env
    ├── types/
    │   └── flight.ts            # FlightStatus, CrewRoleType, CabinClass, FlightRecord, CrewRecord, BookingRecord
    ├── utils/
    │   ├── logger.ts            # Structured timestamped console logger
    │   ├── permissions.ts       # Multi-role matching, cabin class eligibility & allowedClasses mapping
    │   └── customId.ts          # Persistent customId builder/parser (<= 100 chars enforced)
    ├── templates/
    │   └── messages.ts          # All 7 verbatim Discord templates, Event emoji sanitizer, seat/PNR helpers
    ├── canvas/
    │   └── boardingPass.ts      # @napi-rs/canvas 1200x480 Virgin Atlantic PNG boarding pass renderer
    ├── services/
    │   ├── flightService.ts     # Firestore CRUD + atomic transactions (crew overflow/promotion, bookings)
    │   ├── discordSyncService.ts# try/catch-wrapped Discord API sync (Events, Threads, Boards, Host DM, Cleanup)
    │   └── schedulerService.ts  # 30-second Firestore polling loop (T-2h, T-30m, T-0, T+10m)
    ├── commands/
    │   └── flight.ts            # /flight builder (20 options + cabin_class selector) & execute handler
    ├── interactions/
    │   ├── router.ts            # Persistent interactionCreate dispatcher (buttons, selects, modals)
    │   ├── crewHandlers.ts      # Flight Deck, Cabin Crew, Ground Crew, Remove from Flight
    │   ├── bookingHandlers.ts   # Book Flight + Cancel Booking
    │   └── hostHandlers.ts      # Edit Details (category select + 5-field modals), Link, Delay, Cancel, Complete
    └── __tests__/               # node:test unit & simulated flow test suites
```

---

## 2. Node.js Dependencies
- **New Runtime Packages to Install:**
  - `discord.js` (`^14.18.0`) — Discord API v10 Gateway, REST, Builders, Components, Scheduled Events
  - `firebase-admin` (`^13.2.0`) — Firestore Admin SDK via `.env` service account credentials
  - `@napi-rs/canvas` (`^0.1.65`) — High-speed native-prebuilt PNG rendering without `node-gyp`
- **Already Installed:**
  - `dotenv`, `typescript`, `tsx`, `@types/node`

---

## 3. Firebase Firestore Schema & Index Strategy
- **Collection:** `flights/{flightId}`
  - Core metadata (`flightNumber`, `callsign`, `hostId`, `aircraft`, `departureUnix`, dep/arr `Iata/Airport/City/Country`, `islandName`, `inGameRoute`, `terminal`, `cabinClassLabel`, `allowedClasses`, `inFlightAmenities`, `remarks`, `privateServerLink`)
  - Lifecycle & Scheduler state (`status`, `reminderSent`, `staffPingSent`, `announcementSent`, `linkClosedSent`, `missingLinkNotified`, `linkCloseUnix`)
  - Discord references (`eventId`, `eventLink`, `briefingMsgId`, `briefingThreadId`, `crewPanelMsgId`, `boardMsgId`, `reminderMsgId`, `announcementMsgId`, `hostDmMsgId`)
  - Audit/Completion (`totalPax`, `flightRating`, `statusReason`, `createdAt`, `updatedAt`)
- **Subcollection:** `flights/{flightId}/crew/{userId}`
  - `{ userId, roleType, intendedRole, claimedAt }`
- **Subcollection:** `flights/{flightId}/bookings/{userId}`
  - `{ userId, username, cabinClass, seatCode, bookingRef, bookedAt }`
- **Zero Composite Index Design:**
  - Scheduler uses a single-field `where('status', 'in', ['SCHEDULED', 'DELAYED', 'RESCHEDULED', 'CHECKIN_OPEN'])` query (no compound `orderBy`), and crew/booking ordering is done on the small subcollection array in memory. A friend deploying on a fresh Firebase project needs **zero** manual Firestore index creation.

---

## 4. Discord Gateway Intents, Partials & Permissions
- **Gateway Intents (No Privileged Intents Required):**
  - `GatewayIntentBits.Guilds` — Slash commands, guild channels, threads, Scheduled Events, guild button/modal interactions
  - `GatewayIntentBits.GuildMessages` — Posting/editing/deleting flight messages
  - `GatewayIntentBits.DirectMessages` — Host DM Dashboard & Passenger Boarding Pass DM interactions
- **Partials:**
  - `Partials.Channel`, `Partials.Message` — Ensures DM button clicks work cleanly across restarts in `discord.js` v14.
- **Required Guild Bot Permissions:**
  - `ViewChannel`, `SendMessages`, `SendMessagesInThreads`, `CreatePublicThreads`, `ManageThreads`, `ManageMessages`, `ManageEvents`, `EmbedLinks`, `AttachFiles`, `MentionEveryone`, `ReadMessageHistory`.

---

## 5. Persistent `customId` Routing Contract (`<= 100` chars)
Using Firestore auto-generated 20-char `flightId`:
- Crew Panel: `crew:fd:<flightId>`, `crew:cc:<flightId>`, `crew:gc:<flightId>`, `crew:rm:<flightId>` (max 28 chars)
- Booking: `book:go:<flightId>`, `book:cx:<flightId>` (max 28 chars)
- Host Dashboard: `host:ed:<flightId>`, `host:lk:<flightId>`, `host:dl:<flightId>`, `host:cn:<flightId>`, `host:cp:<flightId>` (max 28 chars)
- Host Edit Category Select & Modals: `host:es:<flightId>` (select), `host:em:<cat>:<flightId>` (`core|dep|arr|ops`), `host:lm:<flightId>`, `host:dm:<flightId>`, `host:cm:<flightId>`, `host:pm:<flightId>` (all `<= 33` chars).

---

## 6. `@napi-rs/canvas` Boarding Pass Layout (`1200 x 480` PNG)
- **Geometry:** Main boarding pass (`x: 0..860`) | Vertical perforated tear line & semicircular notches (`x: 860`) | Boarding stub (`x: 860..1200`).
- **Palette:**
  - Header Band (`h: 96px`): Virgin Atlantic crimson-to-plum linear gradient (`#9B002B` -> `#E10A0A` -> `#4A0D4E`).
  - Body: Warm ticket ivory (`#FAF9FB`), crisp divider hairlines (`#E2DCE6`), deep plum primary text (`#1A0E24`), slate field labels (`#6B7280`).
  - Cabin Class Accent Badge: Upper Class (`#5B1354` gold-accented), Premium (`#B81D5B`), Economy (`#D90429`).
- **Content:**
  - Main Pass: `VIRGIN ATLANTIC` + `BOARDING PASS`, Flight `VS{{NUM}}`, large `{{DEP_IATA}}  ✈  {{ARR_IATA}}` + city subtitles, Passenger Name, Cabin Class, Seat Code, Terminal, Departure UTC Time & Date, Aircraft, Booking Ref (`VSXXXX`), and decorative vector barcode.
  - Right Stub: `VS{{NUM}}`, `{{DEP_IATA}} → {{ARR_IATA}}`, Passenger, Class, Seat, Terminal, Ref, and `SKYTEAM` partner tag.
