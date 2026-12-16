import test from 'node:test';
import assert from 'node:assert/strict';
import { CabinClass, CrewRoleType, FlightStatus, type CrewRecord, type FlightRecord } from '../types/flight.js';
import {
  formatEventLocation,
  renderBriefingMessage,
  renderEventDescription,
  renderFlightAnnouncementMessage,
  renderFlightBoardMessage,
  renderFlightLogMessage,
  renderFlightReminderMessage,
  renderFlightUpdateMessage,
  stripCustomEmojis,
} from '../templates/messages.js';

function makeFlight(overrides: Partial<FlightRecord> = {}): FlightRecord {
  return {
    flightId: 'flight123',
    flightNumber: '45',
    callsign: 'VIR45',
    hostId: '100001',
    aircraft: 'Airbus A350-1000',
    departureUnix: 1750020000,
    depIata: 'LHR',
    depAirport: 'London Heathrow Airport',
    depCity: 'London',
    depCountry: 'United Kingdom',
    arrIata: 'JFK',
    arrAirport: 'John F. Kennedy International Airport',
    arrCity: 'New York',
    arrCountry: 'United States',
    islandName: 'Greater Rockford',
    inGameRoute: 'EGLL -> KJFK',
    terminal: 'T3',
    cabinClassLabel: 'Upper Class / Premium / Economy',
    allowedClasses: [CabinClass.UPPER, CabinClass.PREMIUM, CabinClass.ECONOMY],
    inFlightAmenities: 'Complimentary Bar & Wi-Fi',
    remarks: 'On time',
    privateServerLink: 'https://www.roblox.com/games/12345',
    status: FlightStatus.SCHEDULED,
    reminderSent: false,
    staffPingSent: false,
    announcementSent: false,
    linkClosedSent: false,
    missingLinkNotified: false,
    linkCloseUnix: 1750020600,
    eventId: 'ev1',
    eventLink: 'https://discord.com/events/1/2',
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

test('AC-2.1: all 7 message templates preserve custom emojis, mentions, and None fallbacks', () => {
  const flight = makeFlight();
  const crew: CrewRecord[] = [
    { userId: '201', roleType: CrewRoleType.FLIGHT_DECK, intendedRole: null, claimedAt: 1 },
  ];

  const briefing = renderBriefingMessage(flight, crew);
  assert.ok(briefing.includes('<@&1576376016715259964>'));
  assert.ok(briefing.includes('<:icon21:1576521232457662495> Flight Deck (1/2): <@201>'));
  assert.ok(briefing.includes('<:icon21:1576521232457662495> Cabin Crew (0/2): None'));
  assert.ok(briefing.includes('Backup Staff: None'));

  const board = renderFlightBoardMessage(flight);
  assert.ok(board.includes('<:VirginAtlantic169banner:1576520546907070484> **VS45 - LHR <:icon3:1576520773672243310> JFK**'));
  assert.ok(board.includes('<@&1576376016689954960>'));
  assert.ok(board.includes('<:skyteam:1576526500402954315> **A Proud Member of Skyteam**'));

  const reminder = renderFlightReminderMessage(flight);
  assert.ok(reminder.includes('# <:icon23:1576571821145194517> Flight Reminder'));
  assert.ok(reminder.includes('departing <t:1750020000:R>'));

  const delayed = renderFlightUpdateMessage(flight, 'Delayed', 'ATC Flow Control', 1750023600);
  assert.ok(delayed.includes('**Delayed**'));
  assert.ok(delayed.includes('New departure time: <t:1750023600:F> (<t:1750023600:R>).'));

  const cancelled = renderFlightUpdateMessage(flight, 'Cancelled', 'Severe Weather');
  assert.ok(cancelled.includes('**Cancelled**'));
  assert.ok(!cancelled.includes('New departure time:'));

  const log = renderFlightLogMessage(flight, crew, 18, '10/10');
  assert.ok(log.includes('Total Pax: 18'));
  assert.ok(log.includes('Flight Rating: 10/10'));
});

test('AC-2.2: Event description matches exact template and location points to fixed VC URL', () => {
  assert.equal(
    stripCustomEmojis('Snack <:icon21:1576521232457662495> Bar <a:sparkle:999>'),
    'Snack Bar',
  );

  const flight = makeFlight({
    inFlightAmenities: 'Bar <:icon21:1576521232457662495> Lounge',
  });
  const desc = renderEventDescription(flight);
  assert.ok(desc.includes('<:icon8:1576520912579072032> **Hello!** Virgin Atlantic Flight **45** Has been scheduled for its departure to **John F. Kennedy International Airport**.'));
  assert.ok(desc.includes('> <:inflightamenities:1576602753273434272> | **In-Flight Amenities:** Bar Lounge'));
  assert.ok(desc.includes('> <:host:1576600706662662297> | **Flight Host:** <@100001>'));
  assert.ok(desc.includes('-# <:skyteam:1576526500402954315>  A proud member of SkyTeam'));
  assert.equal(
    formatEventLocation(),
    'https://discord.com/channels/1576376016270655631/1576376018170814776',
  );
});

test('AC-2.3: Announcement renders link when open and removes URL completely when closed', () => {
  const flight = makeFlight();
  const openMsg = renderFlightAnnouncementMessage(flight, false);
  assert.ok(openMsg.includes('<#1576527551063658526>'));
  assert.ok(openMsg.includes('[Private Server Link](https://www.roblox.com/games/12345) - Closes <t:1750020600:R>'));

  const closedMsg = renderFlightAnnouncementMessage(flight, true);
  assert.ok(!closedMsg.includes('https://www.roblox.com/games/12345'));
  assert.ok(closedMsg.includes('<:icon16:1576521117588394014> **Private Server Link Closed**'));
});
