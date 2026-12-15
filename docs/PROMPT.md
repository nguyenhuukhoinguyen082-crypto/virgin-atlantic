# Project Specification: Virgin Atlantic Flight Hosting Discord Bot

Follow our **Spec-Driven Development (9-Phase)** workflow from System Instructions.
Start now with **Phase 1 (SPECIFY)** and **Phase 2 (CLARIFY)** based on the master specification below, and stop at **Human Gate 1** for my confirmation before moving to Phase 3.

---

## 1. Tech Stack & Hosting Requirements
- **Language/Framework:** Node.js v20+, `discord.js` v14
- **Database:** Firebase Cloud Firestore (`firebase-admin`)
- **Image Generation:** `@napi-rs/canvas` (for drawing passenger Boarding Passes as PNG attachments)
- **Hosting:** Self-hosted by a friend (must include `.env.example`, `deploy-commands.js`, clean logging, and graceful shutdown handling)

---

## 2. Environment Variables (`.env.example`)
All multi-role checks must support **comma-separated Role IDs**:
```env
# Discord Auth
DISCORD_TOKEN=
CLIENT_ID=
GUILD_ID=

# Firebase Admin SDK
FIREBASE_PROJECT_ID=
FIREBASE_CLIENT_EMAIL=
FIREBASE_PRIVATE_KEY=

# Staff & Operations Roles (comma-separated)
FLIGHT_OPS_ROLE_IDS=
FLIGHT_DECK_ROLE_IDS=
CABIN_CREW_ROLE_IDS=
GROUND_CREW_ROLE_IDS=

# Passenger Cabin Class Roles (3 classes, comma-separated)
CLASS_UPPER_ROLE_IDS=
CLASS_PREMIUM_ROLE_IDS=
CLASS_ECONOMY_ROLE_IDS=

# Channels
CHANNEL_BRIEFING_ID=
CHANNEL_FLIGHT_BOARD_ID=
CHANNEL_REMINDER_ID=
CHANNEL_FLIGHT_ANNOUNCEMENT_ID=
CHANNEL_FLIGHT_UPDATES_ID=
CHANNEL_FLIGHT_LOGS_ID=

# Template Reference IDs
ROLE_BRIEFING_PING_ID=1576376016715259964
ROLE_PASSENGER_PING_ID=1576376016689954960
CHANNEL_RULES_ID=1576527551063658526
```

---

## 3. Firestore Data Model
Use Firestore top-level collection `flights/{flightId}` with subcollections `crew/{userId}` and `bookings/{userId}`:

- **`flights/{flightId}`**
  - `flightNumber`, `callsign`, `hostId`, `aircraft`
  - `departureUnix` (number, Unix seconds)
  - `depIata`, `depAirport`, `depCity`, `depCountry`
  - `arrIata`, `arrAirport`, `arrCity`, `arrCountry`
  - `islandName`, `inGameRoute`, `terminal`, `cabinClassLabel`, `inFlightAmenities`, `remarks`
  - `privateServerLink` (string | null)
  - `status`: `'SCHEDULED' | 'DELAYED' | 'RESCHEDULED' | 'CHECKIN_OPEN' | 'LINK_CLOSED' | 'CANCELLED' | 'COMPLETED'`
  - Scheduler flags: `reminderSent`, `staffPingSent`, `announcementSent`, `linkClosedSent` (booleans), `linkCloseUnix` (number | null)
  - Discord IDs: `eventId`, `eventLink`, `briefingMsgId`, `briefingThreadId`, `crewPanelMsgId`, `boardMsgId`, `reminderMsgId`, `announcementMsgId`, `hostDmMsgId`
  - `createdAt`, `updatedAt`
- **`flights/{flightId}/crew/{userId}`**
  - `userId`, `roleType` (`'FLIGHT_DECK' | 'CABIN_CREW' | 'GROUND_CREW' | 'BACKUP'`), `intendedRole` (tracks which button pushed them to backup if applicable), `claimedAt`
- **`flights/{flightId}/bookings/{userId}`**
  - `userId`, `username`, `cabinClass` (`'UPPER' | 'PREMIUM' | 'ECONOMY'`), `seatCode` (auto-assigned or sequential e.g., `1A`, `14C`), `bookingRef`, `bookedAt`

---

## 4. Exact End-to-End Flight Lifecycle

### Step A: `/flight` Slash Command
1. Verify caller has at least one role in `FLIGHT_OPS_ROLE_IDS`.
2. Collect all flight fields (via slash command options + modal if needed due to Discord's 25-option cap). Validate `departureUnix` is a valid Unix timestamp in the future.
3. Create flight document in Firestore.
4. **Create Discord Guild Scheduled Event (`EntityType.External`):**
   - Start: `departureUnix * 1000`, End: `(departureUnix + 7200) * 1000`.
   - Description: **Event Format** (Note: Discord Scheduled Events cannot render custom guild `<:name:id>` emojis properly; strip or replace custom emojis with clean Unicode icons inside the Event description only).
   - Store `eventId` and `eventLink` in Firestore.
5. **Post Briefing & Create Briefing Thread:**
   - Post the **Briefing Format** message in `CHANNEL_BRIEFING_ID`.
   - Immediately create a public/staff **Discord Thread** attached to that Briefing message (e.g., `VS{{NUM}} | {{DEP_IATA}}-{{ARR_IATA}} Crew Briefing`).
   - Inside that **Briefing Thread**, post the **Crew Role Claim Panel** containing 4 persistent buttons:
     - `Flight Deck`
     - `Cabin Crew`
     - `Ground Crew`
     - `Remove from Flight`
   - Store `briefingMsgId`, `briefingThreadId`, and `crewPanelMsgId` in Firestore.
6. **Post Flight Board:**
   - Post the **Flight Board Format** message in `CHANNEL_FLIGHT_BOARD_ID` with a persistent **"Book Flight (0 Booked)"** button (updates count dynamically).
   - Store `boardMsgId` in Firestore.
7. **Send Host DM Dashboard:**
   - DM the flight host with a live Dashboard Embed showing flight info, crew counts, booked passenger count, and status, plus buttons for:
     - `Edit Flight Details` (Modal to edit any field: time, aircraft, route, terminal, island, amenities, remarks)
     - `Set Server Link` (Modal to set/update `privateServerLink`)
     - `Delay / Reschedule` (Modal for new Unix time + reason)
     - `Cancel Flight` (Modal for reason)
     - `Complete Flight` (Modal pre-filling `Total Pax` from Firestore bookings count, plus `Flight Rating` & optional `Remarks`)
   - Every Host Dashboard edit must update Firestore AND sync changes to the Discord Event, Briefing message, and Flight Board message.

### Step B: Crew Claiming Logic (Inside Briefing Thread)
- Clicking `Flight Deck`, `Cabin Crew`, or `Ground Crew`:
  1. Verify the user has at least one matching role from `.env` (`FLIGHT_DECK_ROLE_IDS`, `CABIN_CREW_ROLE_IDS`, or `GROUND_CREW_ROLE_IDS`).
  2. Prevent duplicate claims if the user already holds a slot on this flight.
  3. Check current count in that role (`max = 2`):
     - If `< 2`: Assign user to that role (`(1/2)` or `(2/2)`).
     - If already `2/2` (full): **Automatically assign the user to `Backup Staff`** and send an ephemeral message explaining the main slot was full so they were placed on Backup Staff.
  4. Immediately edit the parent **Briefing Format** message with updated `(X/2)` counters, `<@userId>` mentions, and `Backup Staff` list, and refresh the Host DM Dashboard.
- Clicking `Remove from Flight`:
  - Removes the user from whichever slot (`FLIGHT_DECK`, `CABIN_CREW`, `GROUND_CREW`, or `BACKUP`) they hold, and updates the Briefing message + Host DM Dashboard.

### Step C: Flight Booking & Drawn Boarding Pass (`@napi-rs/canvas`)
- Clicking **Book Flight** on the Flight Board:
  1. Check the user's Discord roles against `CLASS_UPPER_ROLE_IDS`, `CLASS_PREMIUM_ROLE_IDS`, and `CLASS_ECONOMY_ROLE_IDS` (assign highest eligible class, or show a select menu if they qualify for multiple, or reject ephemerally if they have none).
  2. Save booking in `flights/{flightId}/bookings/{userId}` with generated `bookingRef` and `seatCode`.
  3. Update the Flight Board button label to show the live booking count (`Book Flight (X Booked)`) and update the Host DM Dashboard.
  4. **Draw a Virgin Atlantic Boarding Pass PNG (`@napi-rs/canvas`)** featuring:
     - Virgin Atlantic red/purple header styling, `VS{{FLIGHT_NUM}}`, `{{DEP_IATA}} ✈ {{ARR_IATA}}`
     - Passenger Display Name, Cabin Class (`Upper Class` / `Premium` / `Economy`), Seat Code, Booking Reference, Terminal, Check-In Unix/UTC Time, and Aircraft.
  5. **Send Booking Info + Drawn Boarding Pass via DM** (including a `Cancel Booking` button so passengers can cancel, which deletes the booking and updates the Flight Board count). If the user's DMs are disabled, reply ephemerally with the drawn image and booking details instead.

### Step D: Automated Scheduler (30-Second Firestore Polling)
Poll active flights (`SCHEDULED`, `DELAYED`, `RESCHEDULED`, `CHECKIN_OPEN`):
1. **T - 2 Hours (`now >= departureUnix - 7200`):**
   - Post **Flight Reminder Format** to `CHANNEL_REMINDER_ID` using `<t:{{DEPARTURE_UNIX}}:R>`. Save `reminderMsgId`.
2. **T - 30 Minutes (`now >= departureUnix - 1800`):**
   - **Inside the Briefing Thread (`briefingThreadId`)**, ping `<@{{HOST_ID}}>` and all claimed crew + backup staff, and post the `privateServerLink`.
   - *(Edge case: If `privateServerLink` is still null at T-30m, post a notice in the thread and DM the host urgently to set it via their dashboard.)*
3. **T - 0 Check-In Open (`now >= departureUnix`):**
   - Set `linkCloseUnix = departureUnix + 600` (10 minutes).
   - Post **Flight Announcement Format** to `CHANNEL_FLIGHT_ANNOUNCEMENT_ID` containing `[Private Server Link]({{PRIVATE_SERVER_LINK}}) - Closes <t:{{LINK_CLOSE_UNIX}}:R>`.
   - Save `announcementMsgId`, set status to `CHECKIN_OPEN`.
4. **T + 10 Minutes (`status == 'CHECKIN_OPEN'` and `now >= linkCloseUnix`):**
   - Edit `announcementMsgId`: remove the Private Server Link URL completely and replace the link line with `<:icon16:1576521117588394014> **Private Server Link Closed**`.
   - Set status to `LINK_CLOSED`. Wait passively until host clicks **Complete Flight**.

### Step E: Delay / Reschedule / Cancel / Complete
- **Delay / Reschedule:** Updates Firestore (`departureUnix`, `status`), resets `reminderSent` / `staffPingSent` / `announcementSent` / `linkClosedSent` to `false` if pushed ahead, updates Scheduled Event, Briefing, and Flight Board, and posts **Flight Cancel/Delay/Rescheduled Format** to `CHANNEL_FLIGHT_UPDATES_ID`.
- **Cancel:** Marks `CANCELLED` in Firestore, deletes Scheduled Event, disables Flight Board & Crew buttons, and posts **Flight Cancel/Delay/Rescheduled Format** to `CHANNEL_FLIGHT_UPDATES_ID`.
- **Complete Flight:**
  1. Modal asks for `Total Pax` (defaulting to booked passenger count from Firestore), `Flight Rating`, and optional `Remarks`.
  2. Marks flight `COMPLETED` in Firestore (**preserve all Firestore records permanently**).
  3. Safely deletes from Discord: Flight Board message, Briefing Thread, Briefing message, Reminder message, Announcement message, and ends/deletes Scheduled Event if active.
  4. Posts **Flight Log Format** to `CHANNEL_FLIGHT_LOGS_ID`.
  5. Disables buttons on the Host DM Dashboard and marks it completed.

---

## 5. Exact Message Templates (Preserve All Emojis & IDs)

### 1. BRIEFING FORMAT
```text
Callsign: {{CALLSIGN}}
Aircraft: {{AIRCRAFT}}
Time: <t:{{DEPARTURE_UNIX}}:F> (<t:{{DEPARTURE_UNIX}}:R>)
Route: {{DEP_IATA}} - {{ARR_IATA}}
In-Game Route: {{IN_GAME_ROUTE}}
Remarks: {{REMARKS}}
Ping: <@&1576376016715259964> 

<:icon21:1576521232457662495> Flight Deck ({{FD_COUNT}}/2): {{FD_MENTIONS}}
<:icon21:1576521232457662495> Cabin Crew ({{CC_COUNT}}/2): {{CC_MENTIONS}}
<:icon21:1576521232457662495> Ground Crew ({{GC_COUNT}}/2): {{GC_MENTIONS}}

Backup Staff: {{BACKUP_MENTIONS}}
Event Link: {{EVENT_LINK}}
```

### 2. FLIGHT BOARD FORMAT
```text
<:VirginAtlantic169banner:1576520546907070484> **VS{{FLIGHT_NUM}} - {{DEP_IATA}} <:icon3:1576520773672243310> {{ARR_IATA}}**
-# <:icon20:1576521211884867685> <@&1576376016689954960> 

> <:icon7:1576520882556244018> | **Departure:** {{DEP_AIRPORT}} ({{DEP_IATA}})
> <:icon2:1576520730579968181> | **Arrival:** {{ARR_AIRPORT}} ({{ARR_IATA}})
> <:icon:1576520612011184280> | **Aircraft:** {{AIRCRAFT}}
> <:Red_App_Icon_with_White_Seat_Sym:1576577466192105482> | **Cabin Class:** {{CABIN_CLASS}}
> <:icon23:1576571821145194517> | **Check-In Time:** <t:{{DEPARTURE_UNIX}}:F> (<t:{{DEPARTURE_UNIX}}:R>)

> <:downloadremovebgpreview:1576579776527736942> | **[Flight Card]({{EVENT_LINK}})**

-# <:VirginAtlantic169banner:1576520546907070484>  <:virgin1:1576909537095581706><:virgin2:1576909519307407550><:virgin3:1576909502794567771> - See the world differently
-# <:skyteam:1576526500402954315> **A Proud Member of Skyteam**
```

### 3. EVENT FORMAT (Discord Scheduled Event Description)
```text
**Hello!** Virgin Atlantic Flight **{{FLIGHT_NUM}}** has been scheduled for its departure to **{{ARR_AIRPORT}}**. Please check below for more information!

> **Departure:** {{DEP_AIRPORT}}, {{DEP_CITY}}, {{DEP_COUNTRY}}
> **Arrival:** {{ARR_AIRPORT}}, {{ARR_CITY}}, {{ARR_COUNTRY}}
> **Aircraft:** {{AIRCRAFT}}
> **In-Flight Amenities:** {{IN_FLIGHT_AMENITIES}}
> **Flight Host:** <@{{HOST_ID}}>

Virgin Atlantic - See the world differently
A proud member of SkyTeam
```

### 4. FLIGHT REMINDER FORMAT
```text
# <:icon23:1576571821145194517> Flight Reminder
-# <:icon20:1576521211884867685> <@&1576376016689954960> 

> **Dear Passengers**, Flight Virgin Atlantic {{FLIGHT_NUM}} is departing <t:{{DEPARTURE_UNIX}}:R>. Please check the event card for more information!

-# <:VirginAtlantic169banner:1576520546907070484>  <:virgin1:1576909537095581706><:virgin2:1576909519307407550><:virgin3:1576909502794567771> - See the world differently
-# <:skyteam:1576526500402954315>  A proud member of SkyTeam
```

### 5. FLIGHT CANCEL / DELAY / RESCHEDULED FORMAT
```text
# <:icon9:1576520937728245770> Flight Update

> **Dear Passengers**, Flight **Virgin Atlantic {{FLIGHT_NUM}}** has been **{{ACTION_TYPE}}**, this was caused by **{{REASON}}**.{{NEW_TIME_LINE}} We sincerely apologize for this issue and we hope to see you on our future flights.

-# <:VirginAtlantic169banner:1576520546907070484>  <:virgin1:1576909537095581706><:virgin2:1576909519307407550><:virgin3:1576909502794567771> - See the world differently
-# <:skyteam:1576526500402954315>  A proud member of SkyTeam
```

### 6. FLIGHT ANNOUNCEMENT FORMAT
```text
-# <:icon20:1576521211884867685> <@&1576376016689954960> 

> <:icon7:1576520882556244018> **Dear Passengers**, Flight **Virgin Atlantic {{FLIGHT_NUM}}** has commenced check-in at **{{ISLAND_NAME}}, {{DEP_AIRPORT}}**. Please proceed to terminal **{{TERMINAL}}** for check-in.

> <:icon21:1576521232457662495> Please ensure that you follow the rules at <#1576527551063658526> to help ensure a safe and smooth journey.

<:icon16:1576521117588394014> [Private Server Link]({{PRIVATE_SERVER_LINK}}) - Closes <t:{{LINK_CLOSE_UNIX}}:R>

-# <:VirginAtlantic169banner:1576520546907070484>  <:virgin1:1576909537095581706><:virgin2:1576909519307407550><:virgin3:1576909502794567771> - See the world differently
-# <:skyteam:1576526500402954315>  A proud member of SkyTeam
```

### 7. FLIGHT LOG FORMAT
```text
Callsign: {{CALLSIGN}}
Aircraft: {{AIRCRAFT}}
Time: <t:{{DEPARTURE_UNIX}}:F>
Route: {{DEP_IATA}} - {{ARR_IATA}}
In-Game Route: {{IN_GAME_ROUTE}}
Remarks: {{REMARKS}}
Ping: <@&1576376016715259964>
Total Pax: {{TOTAL_PAX}}
Flight Rating: {{FLIGHT_RATING}}

<:icon21:1576521232457662495> Flight Deck: {{FD_MENTIONS}}
<:icon21:1576521232457662495> Cabin Crew: {{CC_MENTIONS}}
<:icon21:1576521232457662495> Ground Crew: {{GC_MENTIONS}}
```

---

## Begin Now
Execute **Phase 1 (SPECIFY)** and **Phase 2 (CLARIFY)**, then pause and wait for my answers before moving to **Phase 3 (PLAN)**.
