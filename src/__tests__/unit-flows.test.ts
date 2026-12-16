import test from 'node:test';
import assert from 'node:assert/strict';
import { CabinClass, CrewRoleType, FlightStatus, type CrewRecord, type FlightRecord } from '../types/flight.js';
import { evaluateCrewClaimState, evaluateCrewRemovalState } from '../services/flightService.js';
import {
  calculateLinkCloseExtension,
  computeDelayResetFlags,
  evaluateFlightMilestones,
  recalculateTimeAndFlags,
  shouldDeleteCancelNotice,
} from '../services/schedulerService.js';

function makeFlight(overrides: Partial<FlightRecord> = {}): FlightRecord {
  return {
    flightId: 'f1',
    flightNumber: '45',
    callsign: 'VIR45',
    hostId: 'h1',
    aircraft: 'Boeing 787-9',
    departureUnix: 1750020000,
    depIata: 'LHR',
    depAirport: 'Heathrow',
    depCity: 'London',
    depCountry: 'UK',
    arrIata: 'MCO',
    arrAirport: 'Orlando',
    arrCity: 'Orlando',
    arrCountry: 'USA',
    islandName: 'Rockford',
    inGameRoute: 'LHR-MCO',
    terminal: 'T3',
    cabinClassLabel: 'Upper Class / Premium / Economy',
    allowedClasses: [CabinClass.UPPER, CabinClass.PREMIUM, CabinClass.ECONOMY],
    inFlightAmenities: 'Clubhouse',
    remarks: 'None',
    privateServerLink: 'https://roblox.com/private',
    status: FlightStatus.SCHEDULED,
    reminderSent: false,
    staffPingSent: false,
    announcementSent: false,
    linkClosedSent: false,
    missingLinkNotified: false,
    linkCloseUnix: null,
    eventId: null,
    eventLink: null,
    briefingMsgId: null,
    briefingThreadId: null,
    crewPanelMsgId: null,
    boardMsgId: null,
    reminderMsgId: null,
    announcementMsgId: null,
    hostDmMsgId: null,
    totalPax: null,
    flightRating: null,
    statusReason: null,
    createdAt: 1750000000000,
    updatedAt: 1750000000000,
    ...overrides,
  };
}

test('AC-4.1 & AC-4.2: crew capacity 2/2 overflow to BACKUP, duplicate guard, and auto-promotion', () => {
  const crew: CrewRecord[] = [
    { userId: 'u1', roleType: CrewRoleType.FLIGHT_DECK, intendedRole: null, claimedAt: 100 },
    { userId: 'u2', roleType: CrewRoleType.FLIGHT_DECK, intendedRole: null, claimedAt: 200 },
  ];

  assert.deepEqual(evaluateCrewClaimState(crew, 'u1', CrewRoleType.CABIN_CREW), {
    outcome: 'ALREADY_CLAIMED',
    existingRole: CrewRoleType.FLIGHT_DECK,
  });

  assert.deepEqual(evaluateCrewClaimState(crew, 'u3', CrewRoleType.FLIGHT_DECK), {
    outcome: 'BACKUP',
    intendedRole: CrewRoleType.FLIGHT_DECK,
  });

  crew.push({
    userId: 'u3',
    roleType: CrewRoleType.BACKUP,
    intendedRole: CrewRoleType.FLIGHT_DECK,
    claimedAt: 300,
  });
  crew.push({
    userId: 'u4',
    roleType: CrewRoleType.BACKUP,
    intendedRole: CrewRoleType.FLIGHT_DECK,
    claimedAt: 400,
  });

  assert.deepEqual(evaluateCrewRemovalState(crew, 'u1'), {
    removed: true,
    removedRole: CrewRoleType.FLIGHT_DECK,
    promotedUserId: 'u3',
    promotedRole: CrewRoleType.FLIGHT_DECK,
  });
});

test('AC-4.3: scheduler milestone progression and missing server link hold', () => {
  const dep = 1750020000;

  assert.deepEqual(evaluateFlightMilestones(makeFlight(), dep - 7201), []);
  assert.deepEqual(evaluateFlightMilestones(makeFlight(), dep - 7200), ['SEND_REMINDER']);
  assert.deepEqual(
    evaluateFlightMilestones(makeFlight({ reminderSent: true }), dep - 1800),
    ['SEND_STAFF_PING'],
  );

  assert.deepEqual(
    evaluateFlightMilestones(
      makeFlight({ reminderSent: true, staffPingSent: true }),
      dep,
    ),
    ['OPEN_CHECKIN'],
  );

  assert.deepEqual(
    evaluateFlightMilestones(
      makeFlight({ reminderSent: true, staffPingSent: true, privateServerLink: null }),
      dep,
    ),
    ['NOTIFY_MISSING_LINK'],
  );
  assert.deepEqual(
    evaluateFlightMilestones(
      makeFlight({
        reminderSent: true,
        staffPingSent: true,
        privateServerLink: null,
        missingLinkNotified: true,
      }),
      dep + 30,
    ),
    [],
  );

  assert.deepEqual(
    evaluateFlightMilestones(
      makeFlight({
        status: FlightStatus.CHECKIN_OPEN,
        reminderSent: true,
        staffPingSent: true,
        announcementSent: true,
        linkCloseUnix: dep + 600,
      }),
      dep + 600,
    ),
    ['CLOSE_LINK'],
  );
});

test('AC-4.4: delay resets future milestones selectively and recalculates stale messages', () => {
  const now = 1750010000;
  const farResets = computeDelayResetFlags(now + 10800, now, {
    reminderSent: true,
    staffPingSent: true,
  });
  assert.equal(farResets.reminderSent, false);
  assert.equal(farResets.staffPingSent, false);
  assert.equal(farResets.announcementSent, false);

  const shortResets = computeDelayResetFlags(now + 2700, now, {
    reminderSent: true,
    staffPingSent: true,
  });
  assert.equal(shortResets.reminderSent, true);
  assert.equal(shortResets.staffPingSent, false);

  // Moving a CHECKIN_OPEN flight 3 hours forward reverts status, resets flags, and flags stale announcement + reminder deletion
  const openFlight = makeFlight({
    status: FlightStatus.CHECKIN_OPEN,
    departureUnix: now - 120,
    reminderSent: true,
    reminderMsgId: 'rem1',
    staffPingSent: true,
    announcementSent: true,
    announcementMsgId: 'ann1',
    linkCloseUnix: now + 480,
  });
  const recalc = recalculateTimeAndFlags(openFlight, now + 10800, now, 'DELAY');
  assert.equal(recalc.patch.status, FlightStatus.DELAYED);
  assert.equal(recalc.patch.reminderSent, false);
  assert.equal(recalc.patch.announcementSent, false);
  assert.equal(recalc.patch.linkCloseUnix, null);
  assert.equal(recalc.deleteReminderMsgId, 'rem1');
  assert.equal(recalc.deleteAnnouncementMsgId, 'ann1');

  // Extending link close while CHECKIN_OPEN adds mathematically
  assert.equal(calculateLinkCloseExtension(openFlight, 300, now), now + 780);
});

test('AC-4.5: cancelled flight notice deletes only after 24h window and once per notice', () => {
  const now = 1750010000;
  const cancelled = makeFlight({
    status: FlightStatus.CANCELLED,
    cancelNoticeMsgId: 'cancel_msg_1',
    cancelNoticeDeleteAtUnix: now + 86_400,
    cancelNoticeDeleted: false,
  });

  assert.equal(shouldDeleteCancelNotice(cancelled, now + 86_399), false);
  assert.equal(shouldDeleteCancelNotice(cancelled, now + 86_400), true);
  assert.equal(shouldDeleteCancelNotice({ ...cancelled, cancelNoticeDeleted: true }, now + 90_000), false);
});
