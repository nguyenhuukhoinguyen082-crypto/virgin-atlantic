# SPEC.md — Virgin Atlantic Flight Hosting Discord Bot

## 1. Overview & Architecture Principles
A production-grade, self-hostable **Discord Bot** built with **Node.js v20+**, **`discord.js` v14**, **Firebase Cloud Firestore (`firebase-admin`)**, and **`@napi-rs/canvas`** to manage the end-to-end lifecycle of Virgin Atlantic virtual airline flights.

### Core Reliability Mandates
1. **Zero In-Memory Timers for Flight Milestones:** All scheduled actions (`T-2h`, `T-30m`, `T-0`, `T+10m`) are driven by a persistent **30-second Firestore polling scheduler** comparing `Date.now() / 1000` against stored Unix timestamps and boolean sent flags. Bot restarts never lose flight state or miss upcoming milestones.
2. **Persistent Component Routing:** Zero `MessageComponentCollector` instances. Every button, select menu, and modal uses structured `customId` strings (`<action>:<subaction>:<flightId>[:<extra>]`, strictly `<= 100` chars) routed globally via `interactionCreate`.
3. **Graceful Resilience:** All Discord API mutations (DMs, message edits/deletes, thread deletes, Scheduled Event updates/deletes) are wrapped in `try/catch` blocks so deleted channels/messages, missing events, or locked user DMs never crash the process.
4. **Multi-Role `.env` Support:** Every role permission/eligibility check parses comma-separated Discord Role IDs from `.env` (trimming whitespace and ignoring empty tokens).

---

## 2. Environment Configuration (`.env.example`)
- **Discord Auth:** `DISCORD_TOKEN`, `CLIENT_ID`, `GUILD_ID`
- **Firebase Admin SDK:** `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (with `\n` unescaping)
- **Staff & Operations Roles (comma-separated):**
  - `FLIGHT_OPS_ROLE_IDS` — Authorized to invoke `/flight`
  - `FLIGHT_DECK_ROLE_IDS` — Authorized to claim Flight Deck slots
  - `CABIN_CREW_ROLE_IDS` — Authorized to claim Cabin Crew slots
  - `GROUND_CREW_ROLE_IDS` — Authorized to claim Ground Crew slots
- **Passenger Cabin Class Roles (comma-separated):**
  - `CLASS_UPPER_ROLE_IDS`
  - `CLASS_PREMIUM_ROLE_IDS`
  - `CLASS_ECONOMY_ROLE_IDS`
- **Channels:**
  - `CHANNEL_BRIEFING_ID`
  - `CHANNEL_FLIGHT_BOARD_ID`
  - `CHANNEL_REMINDER_ID`
  - `CHANNEL_FLIGHT_ANNOUNCEMENT_ID`
  - `CHANNEL_FLIGHT_UPDATES_ID`
  - `CHANNEL_FLIGHT_LOGS_ID`
- **Template Reference IDs (with defaults matching server templates):**
  - `ROLE_BRIEFING_PING_ID=1576376016715259964`
  - `ROLE_PASSENGER_PING_ID=1576376016689954960`
  - `CHANNEL_RULES_ID=1576527551063658526`

---

## 3. Firestore Data Schema

### 3.1 `flights/{flightId}`
| Field | Type | Description |
|---|---|---|
| `flightId` | `string` | Unique Firestore document ID |
| `flightNumber` | `string` | Numeric or normalized flight number (e.g., `"45"`) |
| `callsign` | `string` | ATC callsign (e.g., `"VIR45"`) |
| `hostId` | `string` | Discord User ID of the flight host |
| `aircraft` | `string` | Aircraft type (e.g., `"Airbus A350-1000"`) |
| `departureUnix` | `number` | Scheduled departure in Unix seconds |
| `depIata` | `string` | Departure 3-letter IATA code (uppercase) |
| `depAirport` | `string` | Departure airport full name |
| `depCity` | `string` | Departure city |
| `depCountry` | `string` | Departure country |
| `arrIata` | `string` | Arrival 3-letter IATA code (uppercase) |
| `arrAirport` | `string` | Arrival airport full name |
| `arrCity` | `string` | Arrival city |
| `arrCountry` | `string` | Arrival country |
| `islandName` | `string` | In-game island/map name |
| `inGameRoute` | `string` | In-game route display string |
| `terminal` | `string` | Departure terminal |
| `cabinClassLabel` | `string` | Display string for Flight Board `Cabin Class` |
| `inFlightAmenities` | `string` | Amenities description for Scheduled Event |
| `remarks` | `string` | Operational remarks |
| `privateServerLink` | `string \| null` | Roblox/in-game private server URL |
| `status` | `FlightStatus` | `'SCHEDULED' \| 'DELAYED' \| 'RESCHEDULED' \| 'CHECKIN_OPEN' \| 'LINK_CLOSED' \| 'CANCELLED' \| 'COMPLETED'` |
| `reminderSent` | `boolean` | T-2h reminder posted flag |
| `staffPingSent` | `boolean` | T-30m staff briefing thread ping + link posted flag |
| `announcementSent` | `boolean` | T-0 check-in announcement posted flag |
| `linkClosedSent` | `boolean` | T+10m announcement edited to close link flag |
| `linkCloseUnix` | `number \| null` | Unix seconds when private server link closes (`departureUnix + 600`) |
| `eventId` | `string \| null` | Discord Guild Scheduled Event ID |
| `eventLink` | `string \| null` | Discord Guild Scheduled Event URL |
| `briefingMsgId` | `string \| null` | Briefing message ID in `CHANNEL_BRIEFING_ID` |
| `briefingThreadId` | `string \| null` | Thread ID attached to briefing message |
| `crewPanelMsgId` | `string \| null` | Crew role claim panel message ID inside thread |
| `boardMsgId` | `string \| null` | Flight Board message ID in `CHANNEL_FLIGHT_BOARD_ID` |
| `reminderMsgId` | `string \| null` | Reminder message ID in `CHANNEL_REMINDER_ID` |
| `announcementMsgId` | `string \| null` | Announcement message ID in `CHANNEL_FLIGHT_ANNOUNCEMENT_ID` |
| `hostDmMsgId` | `string \| null` | Host DM Dashboard message ID |
| `totalPax` | `number \| null` | Final passenger count recorded upon completion |
| `flightRating` | `string \| null` | Final rating recorded upon completion |
| `statusReason` | `string \| null` | Latest delay/reschedule/cancel reason |
| `createdAt` | `number` | Unix ms timestamp |
| `updatedAt` | `number` | Unix ms timestamp |

### 3.2 `flights/{flightId}/crew/{userId}`
| Field | Type | Description |
|---|---|---|
| `userId` | `string` | Discord User ID |
| `roleType` | `'FLIGHT_DECK' \| 'CABIN_CREW' \| 'GROUND_CREW' \| 'BACKUP'` | Assigned slot |
| `intendedRole` | `'FLIGHT_DECK' \| 'CABIN_CREW' \| 'GROUND_CREW' \| null` | Original role button clicked when overflowed to `BACKUP` |
| `claimedAt` | `number` | Unix ms timestamp |

### 3.3 `flights/{flightId}/bookings/{userId}`
| Field | Type | Description |
|---|---|---|
| `userId` | `string` | Discord User ID |
| `username` | `string` | Passenger Discord display name / username |
| `cabinClass` | `'UPPER' \| 'PREMIUM' \| 'ECONOMY'` | Booked cabin class |
| `seatCode` | `string` | Assigned seat code (e.g., `1A`, `10B`, `21C`) |
| `bookingRef` | `string` | Unique 6-char alphanumeric PNR (e.g., `VS8K2M`) |
| `bookedAt` | `number` | Unix ms timestamp |

---

## 4. User Flows & Discord UI Specifications

### 4.1 `/flight` Slash Command (Step A)
1. **Access Control:** Verify `interaction.member` holds at least one role in `FLIGHT_OPS_ROLE_IDS`. Reject ephemerally otherwise.
2. **Input & Validation (All via `/flight` Slash Command Options):**
   - Collect all 20 flight options directly on `/flight` (within Discord's 25-option cap), including a **`cabin_class` choice selector** (`All Classes (Upper Class / Premium / Economy)`, `Upper Class & Premium`, `Upper Class`, `Premium`, `Economy`) which sets both `cabinClassLabel` and `allowedClasses` (`['UPPER', 'PREMIUM', 'ECONOMY']`, etc.), plus an optional `host` user option (defaults to command caller).
   - Enforce **4-hour minimum lead time**: validate `departureUnix >= Math.floor(Date.now() / 1000) + 14400`.
   - Validate `privateServerLink` (if provided) is a valid `http://` or `https://` URL.
3. **Create Firestore Document:** Write `flights/{flightId}` with initial `status: 'SCHEDULED'` and all scheduler flags `false`.
4. **Create Discord Guild Scheduled Event (`EntityType.External`):**
   - `name`: `Virgin Atlantic VS{{FLIGHT_NUM}} | {{DEP_IATA}} - {{ARR_IATA}}`
   - `entityMetadata.location`: `{{ISLAND_NAME}} - Terminal {{TERMINAL}}` (safely truncated to `<= 100` chars)
   - `scheduledStartTime`: `departureUnix * 1000`
   - `scheduledEndTime`: `(departureUnix + 7200) * 1000`
   - `description`: Rendered **Event Format** with any custom `<a?:name:id>` Discord emojis stripped/replaced cleanly.
   - Store `eventId` and `eventLink`.
5. **Post Briefing & Create Briefing Thread:**
   - Post **Briefing Format** in `CHANNEL_BRIEFING_ID` (rendering `None` when a crew list or backup list is empty).
   - Start a Discord Thread on that message named `VS{{FLIGHT_NUM}} | {{DEP_IATA}}-{{ARR_IATA}} Crew Briefing`.
   - Post the **Crew Role Claim Panel** inside the thread with 4 persistent buttons:
     - `crew:claim_fd:<flightId>` — **Flight Deck** (Primary)
     - `crew:claim_cc:<flightId>` — **Cabin Crew** (Primary)
     - `crew:claim_gc:<flightId>` — **Ground Crew** (Primary)
     - `crew:remove:<flightId>` — **Remove from Flight** (Danger)
   - Store `briefingMsgId`, `briefingThreadId`, `crewPanelMsgId`.
6. **Post Flight Board:**
   - Post **Flight Board Format** in `CHANNEL_FLIGHT_BOARD_ID` with persistent button:
     - `book:start:<flightId>` — **Book Flight (0 Booked)** (Success/Primary)
   - Store `boardMsgId`.
7. **Send Host DM Dashboard:**
   - DM the host an Embed summarizing flight details, status, crew counts (`FD X/2`, `CC X/2`, `GC X/2`, `Backup X`), booked passenger count, and server link status (`Set` / `Not Set`).
   - Attach persistent dashboard buttons across 2 ActionRows:
     - `host:edit:<flightId>` — **Edit Flight Details**
     - `host:link:<flightId>` — **Set Server Link**
     - `host:delay:<flightId>` — **Delay / Reschedule**
     - `host:cancel:<flightId>` — **Cancel Flight**
     - `host:complete:<flightId>` — **Complete Flight**
   - Store `hostDmMsgId`. If Host DMs are closed, notify ephemerally in the `/flight` reply.

### 4.2 Crew Claiming Inside Briefing Thread (Step B)
1. **Role Verification:** Check caller's roles against `FLIGHT_DECK_ROLE_IDS`, `CABIN_CREW_ROLE_IDS`, or `GROUND_CREW_ROLE_IDS`. Reject ephemerally if unauthorized.
2. **Duplicate Prevention:** Check `flights/{flightId}/crew/{userId}`. If the user already holds *any* slot (`FLIGHT_DECK`, `CABIN_CREW`, `GROUND_CREW`, or `BACKUP`) on this flight, reject ephemerally instructing them to click `Remove from Flight` first.
3. **Capacity & Overflow (Atomic Transaction):**
   - Run inside a Firestore transaction to prevent race conditions when two staff click simultaneously.
   - Count active documents in `crew` with `roleType === targetRole`.
   - If `< 2`: Create `crew/{userId}` with `roleType: targetRole`, `intendedRole: null`.
   - If `>= 2`: Create `crew/{userId}` with `roleType: 'BACKUP'`, `intendedRole: targetRole`, and reply ephemerally noting the primary slot was full (`2/2`) so they were placed on **Backup Staff**.
4. **Live Sync:** Re-render and edit `briefingMsgId` with updated `(X/2)` counts, `<@userId>` mentions (`None` if 0), and `Backup Staff` list; refresh `hostDmMsgId`.
5. **Remove from Flight & Backup Auto-Promotion (`crew:remove:<flightId>`):**
   - Delete `crew/{userId}` inside a Firestore transaction.
   - If the removed user held a main slot (`FLIGHT_DECK`, `CABIN_CREW`, `GROUND_CREW`), query `BACKUP` crew ordered by `claimedAt ASC` for the earliest member whose `intendedRole` matches the freed slot (and who still holds eligibility). Promote that user from `BACKUP` to the freed main slot, notify them via DM and/or inside `briefingThreadId`, and update `briefingMsgId` + `hostDmMsgId`.

### 4.3 Passenger Booking & Boarding Pass PNG (Step C)
1. **Flight State Guard:** Reject ephemerally if `status` is `LINK_CLOSED`, `CANCELLED`, or `COMPLETED`.
2. **Duplicate Booking Guard:** Check `flights/{flightId}/bookings/{userId}`. Reject ephemerally if already booked (showing their existing booking ref & seat).
3. **Cabin Class Eligibility Check:**
   - Evaluate caller's guild roles against `CLASS_UPPER_ROLE_IDS`, `CLASS_PREMIUM_ROLE_IDS`, `CLASS_ECONOMY_ROLE_IDS`, intersected with the flight's `allowedClasses`.
   - Reject ephemerally if user holds none of the eligible cabin class roles for this flight.
   - **Auto-assign highest eligible class** (`UPPER` > `PREMIUM` > `ECONOMY`).
4. **Booking Creation (Transaction):**
   - Generate unique `bookingRef` (e.g., `VS` + 4 alphanumeric chars) and sequential `seatCode` tailored to cabin class (`Upper`: `1A, 1K, 2A, 2K...`, `Premium`: `10A, 10C, 10H, 10K...`, `Economy`: `20A-20F...`).
   - Write `flights/{flightId}/bookings/{userId}`.
5. **Canvas Boarding Pass (`@napi-rs/canvas`):**
   - Render a high-resolution (`1200x480` PNG) Virgin Atlantic Boarding Pass featuring:
     - Virgin Atlantic crimson/magenta-purple gradient header & clean white/cream ticket body with perforated stub divider
     - `VS{{FLIGHT_NUM}}` and `{{DEP_IATA}} ✈ {{ARR_IATA}}` route block
     - Passenger Display Name, Cabin Class (`Upper Class` / `Premium` / `Economy`), Seat Code, Booking Reference, Terminal, Departure/Check-In UTC/Unix formatted time, Aircraft, and decorative barcode block.
6. **Delivery & Cancellation:**
   - Send DM to passenger containing booking summary embed + Boarding Pass PNG attachment + `book:cancel:<flightId>` (**Cancel Booking**) button.
   - If DM fails (`50007` Cannot send messages to this user), send the Boarding Pass PNG + booking details + `Cancel Booking` button ephemerally in the interaction reply.
   - Update `boardMsgId` button label (`Book Flight (X Booked)`) and refresh `hostDmMsgId`.
7. **Cancel Booking (`book:cancel:<flightId>`):**
   - Reject if flight is `COMPLETED` or `CANCELLED`.
   - Delete `flights/{flightId}/bookings/{userId}`.
   - Update the DM/ephemeral message to indicate booking cancelled & disable button.
   - Update `boardMsgId` booking count and refresh `hostDmMsgId`.

### 4.4 Automated 30-Second Polling Scheduler (Step D)
Every 30 seconds (with concurrency lock so overlapping ticks never double-fire):
Query Firestore for flights where `status` is in `['SCHEDULED', 'DELAYED', 'RESCHEDULED', 'CHECKIN_OPEN']`:
1. **T - 2 Hours (`!reminderSent && now >= departureUnix - 7200`):**
   - Post **Flight Reminder Format** to `CHANNEL_REMINDER_ID`.
   - Persist `reminderSent: true`, `reminderMsgId`.
2. **T - 30 Minutes (`!staffPingSent && now >= departureUnix - 1800`):**
   - Fetch all `crew` docs; gather `<@hostId>` + all crew & backup `<@userId>` mentions.
   - If `privateServerLink` is set: post ping + link inside `briefingThreadId`.
   - If `privateServerLink` is `null`: post urgent notice in `briefingThreadId` that the server link is pending, and DM the host urgently to set it via their dashboard.
   - Persist `staffPingSent: true`.
3. **T - 0 Check-In Open (`!announcementSent && now >= departureUnix`):**
   - If `privateServerLink` is still `null`, do not post a broken link publicly; DM the host urgently (once) and retry once set.
   - Otherwise set `linkCloseUnix = departureUnix + 600`.
   - Post **Flight Announcement Format** to `CHANNEL_FLIGHT_ANNOUNCEMENT_ID`.
   - Persist `announcementSent: true`, `announcementMsgId`, `linkCloseUnix`, `status: 'CHECKIN_OPEN'`.
   - Refresh `hostDmMsgId`.
4. **T + 10 Minutes (`status === 'CHECKIN_OPEN' && !linkClosedSent && linkCloseUnix && now >= linkCloseUnix`):**
   - Edit `announcementMsgId` in `CHANNEL_FLIGHT_ANNOUNCEMENT_ID`: replace the Private Server Link line with `<:icon16:1576521117588394014> **Private Server Link Closed**` (completely removing the URL).
   - Persist `linkClosedSent: true`, `status: 'LINK_CLOSED'`.
   - Refresh `hostDmMsgId`.

### 4.5 Host Dashboard Actions (Step E)
- **Edit Flight Details (`host:edit:<flightId>`):** Sends an ephemeral/DM **Select Menu** of edit categories (*Core & Time*, *Departure Airport*, *Arrival Airport*, *Operations & Remarks*), each opening a pre-filled 5-field Modal, writing updates to Firestore, and syncing Scheduled Event, `briefingMsgId`, `boardMsgId`, and `hostDmMsgId`.
- **Set Server Link (`host:link:<flightId>`):** Validates URL, updates `privateServerLink` in Firestore, refreshes `hostDmMsgId`, and if `staffPingSent` already occurred without a link, posts the newly set link into `briefingThreadId`.
- **Delay / Reschedule (`host:delay:<flightId>`):** Modal accepts Action Type (`Delayed` or `Rescheduled`), New Departure Unix Timestamp (validated in future), and Reason. Resets milestone flags (`reminderSent`, `staffPingSent`, `announcementSent`, `linkClosedSent` as appropriate for the new time), updates `status`, updates Scheduled Event, `briefingMsgId`, `boardMsgId`, `hostDmMsgId`, and posts **Flight Cancel/Delay/Rescheduled Format** to `CHANNEL_FLIGHT_UPDATES_ID` with `{{NEW_TIME_LINE}} = " New departure time: <t:{{NEW_UNIX}}:F> (<t:{{NEW_UNIX}}:R>)."` .
- **Cancel Flight (`host:cancel:<flightId>`):** Modal accepts Reason. Updates `status: 'CANCELLED'`, deletes Scheduled Event, disables Flight Board & Crew buttons, refreshes `hostDmMsgId`, and posts **Flight Cancel/Delay/Rescheduled Format** to `CHANNEL_FLIGHT_UPDATES_ID`.
- **Complete Flight (`host:complete:<flightId>`):**
  1. Modal pre-fills `Total Pax` with current booking count from Firestore, plus `Flight Rating` and optional `Remarks`.
  2. Updates Firestore `status: 'COMPLETED'`, `totalPax`, `flightRating`, `remarks` (**all flight, crew, and booking documents are preserved permanently in Firestore**).
  3. Safely deletes Discord artifacts: `boardMsgId`, `briefingThreadId`, `briefingMsgId`, `reminderMsgId`, `announcementMsgId`, and ends/deletes Scheduled Event (`eventId`).
  4. Posts **Flight Log Format** to `CHANNEL_FLIGHT_LOGS_ID`.
  5. Disables all Host DM Dashboard buttons and marks the dashboard `COMPLETED`.

---

## 5. Message Templates & Custom Emojis
All 7 templates (`Briefing Format`, `Flight Board Format`, `Event Format`, `Flight Reminder Format`, `Flight Cancel/Delay/Rescheduled Format`, `Flight Announcement Format`, `Flight Log Format`) must match the master specification verbatim, preserving all custom emoji IDs (`<:name:id>`), role mentions, and channel mentions.
