# TEST_PLAN.md — Phase 6 Analysis & Phase 7 Acceptance Test Plan

## Phase 6: Cross-Check Analysis (`SPEC.md` vs. `PLAN.md` vs. `TASKS.md`)

1. **DM Interaction Context (`interaction.guild === null`):**
   - *Finding:* Both **Host DM Dashboard** actions (`host:*`) and passenger **Cancel Booking** (`book:cx:*`) execute inside DM channels where `interaction.guild` and `interaction.member` are `null`.
   - *Resolution:* All sync operations in `discordSyncService.ts` must resolve the target Guild and Channels via `client.guilds.fetch(config.guildId)` and `client.channels.fetch(...)` rather than `interaction.guild`. Host authorization checks `interaction.user.id === flight.hostId`.
2. **Discord Modal Constraints (`5` inputs max, `showModal` cannot follow `deferReply`):**
   - *Finding:* Editing all 18 flight metadata fields requires splitting across 4 category modals (`core`: 5, `dep`: 4, `arr`: 4, `ops`: 5) launched via a Category Select Menu. Furthermore, any button/select handler that opens a modal must call `interaction.showModal(...)` directly without deferring first.
   - *Resolution:* Verified in `hostHandlers.ts` design; `TextInput` `.setValue()` is guarded against empty strings and truncated to Discord max lengths.
3. **Seat Assignment Collisions After Cancellation:**
   - *Finding:* Assigning sequential seats purely via `bookings.length` causes duplicate seat codes when an earlier passenger cancels (`1A`, `1K` -> `1A` cancels -> next booking gets index `1` = `1K` duplicate).
   - *Resolution:* Inside the Firestore booking transaction, collect all occupied `seatCode` values into a `Set` and pick the first unoccupied seat in that cabin class's seat grid (`Upper`: `1A, 1K, 2A, 2K...`, `Premium`: `10A, 10C, 10H, 10K...`, `Economy`: `20A..20F...`).
4. **Scheduled Event Past-Timestamp & Completion Errors:**
   - *Finding:* Discord API rejects Scheduled Event edits if `scheduledStartTime` is in the past (`50035`) or if an already-completed/deleted event is deleted again (`10070`).
   - *Resolution:* Only update `scheduledStartTime`/`scheduledEndTime` when `departureUnix * 1000 > Date.now()` and event status is `Scheduled`; wrap all Scheduled Event edits/deletes in `try/catch`.
5. **Custom `customId` <= 100 Characters & 3-Second Ack:**
   - *Finding:* All `customId`s use compact 2-char action codes (`<= 33` chars total with 20-char Firestore IDs) and assert `<= 100` chars. Non-modal handlers immediately `deferReply({ flags: MessageFlags.Ephemeral })` or `deferUpdate()` before Canvas/Firestore I/O.
6. **Delay/Reschedule Flag Reset Edge Case:**
   - *Finding:* Pushing `departureUnix` forward via `host:delay` must selectively reset `reminderSent`, `staffPingSent`, `announcementSent`, `linkClosedSent`, and `missingLinkNotified` whenever the new threshold is back in the future, and restore `status` from `CHECKIN_OPEN` to `DELAYED`/`RESCHEDULED` so the scheduler picks it up again.

---

## Phase 7: Acceptance Criteria & Test Cases (Defined Before Implementation)

### Suite 1: Pure Utilities, `customId`, Permissions & Seat/PNR Logic (`unit-core.test.ts`)
- **AC-1.1 (`customId`):** `buildCustomId` produces deterministic `prefix:action:flightId` strings, parses them back accurately, and throws if total length exceeds `100` chars.
- **AC-1.2 (Role Parsing & Multi-Role Check):** `parseRoleIds(" 111 , 222, ,333 ")` returns `['111', '222', '333']`; `hasAnyRole(memberRoles, allowedRoles)` returns `true` on any overlap and `false` otherwise.
- **AC-1.3 (Cabin Class Selector & Highest-Class Assignment):**
  - Selecting `All Classes`, `Upper Class & Premium`, `Upper Class`, `Premium`, or `Economy` maps cleanly to `cabinClassLabel` + `allowedClasses`.
  - Given user roles `[UPPER, ECONOMY]` and `allowedClasses: ['UPPER', 'PREMIUM', 'ECONOMY']`, `selectCabinClass` assigns `'UPPER'`.
  - Given user roles `[UPPER]` and `allowedClasses: ['ECONOMY']`, `selectCabinClass` returns `null` (ineligible for this Economy-only flight).
- **AC-1.4 (Seat Collision Avoidance & PNR):**
  - `assignNextSeat('UPPER', ['1A', '2A'])` returns `'1K'` (fills gap without colliding).
  - `generateBookingRef` returns `VS` + 4 uppercase alphanumeric chars matching `/^VS[A-Z0-9]{4}$/`.
- **AC-1.5 (Lead Time & URL Validation):**
  - `validateDepartureUnix(now + 14399, now)` fails 4-hour minimum check; `now + 14400` passes.
  - `normalizeFlightNumber('VS45')` -> `'45'`; `normalizeFlightNumber('07')` -> `'07'`.

### Suite 2: Verbatim Message Templates & Emoji Sanitizer (`unit-templates.test.ts`)
- **AC-2.1 (All 7 Templates):** Each template (`Briefing`, `Flight Board`, `Event`, `Flight Reminder`, `Flight Cancel/Delay/Rescheduled`, `Flight Announcement`, `Flight Log`) preserves every custom `<:name:id>` emoji, role mention, and channel mention verbatim, and renders `None` when crew/backup lists are empty.
- **AC-2.2 (Event Emoji Stripping):** `stripCustomEmojis("Snack <:icon21:1576521232457662495> Bar <a:sparkle:999>")` returns `"Snack Bar"` with zero `<:...:...>` tokens remaining.
- **AC-2.3 (Link Closed Edit):** `renderClosedAnnouncement` removes the private server URL completely and outputs `<:icon16:1576521117588394014> **Private Server Link Closed**`.

### Suite 3: `@napi-rs/canvas` Boarding Pass PNG (`unit-canvas.test.ts`)
- **AC-3.1 (Valid High-Res PNG):** `renderBoardingPass(...)` resolves to a non-empty `Buffer` starting with PNG magic bytes (`89 50 4E 47 0D 0A 1A 0A`) and dimensions `1200 x 480` for all 3 cabin classes (`UPPER`, `PREMIUM`, `ECONOMY`).

### Suite 4: Crew Overflow, Backup Auto-Promotion & Scheduler State Machine (`unit-flows.test.ts`)
- **AC-4.1 (Crew Capacity & Backup Overflow):** Simulated state transitions allow 2 `FLIGHT_DECK` claims; the 3rd claim overflows automatically to `BACKUP` with `intendedRole: 'FLIGHT_DECK'`. Duplicate claim by the same user is rejected.
- **AC-4.2 (Backup Auto-Promotion on Removal):** Removing user #1 from `FLIGHT_DECK` automatically promotes user #3 from `BACKUP` (`intendedRole === 'FLIGHT_DECK'`) into `FLIGHT_DECK` and returns `{ promotedUserId }`.
- **AC-4.3 (Scheduler Milestone Progression):** Pure scheduler evaluator `evaluateFlightTick(flight, now)`:
  - At `departureUnix - 7200`: emits `SEND_REMINDER`.
  - At `departureUnix - 1800`: emits `SEND_STAFF_PING` (with `hasServerLink: true` or `false`).
  - At `departureUnix` with `privateServerLink`: emits `OPEN_CHECKIN` and sets `linkCloseUnix = departureUnix + 600`.
  - At `departureUnix` with `privateServerLink === null`: emits `NOTIFY_MISSING_LINK` (once) and holds `OPEN_CHECKIN`.
  - At `linkCloseUnix` while `CHECKIN_OPEN`: emits `CLOSE_LINK` and sets `status = 'LINK_CLOSED'`.
- **AC-4.4 (Delay Flag Reset):** `computeDelayResetFlags(newDepartureUnix, now)` accurately resets future milestone booleans while preserving milestones whose new window is already past (if any).
