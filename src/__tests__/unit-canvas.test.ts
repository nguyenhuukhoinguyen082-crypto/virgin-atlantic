import test from 'node:test';
import assert from 'node:assert/strict';
import { CabinClass, FlightStatus, type BookingRecord, type FlightRecord } from '../types/flight.js';
import { renderBoardingPass } from '../canvas/boardingPass.js';

const sampleFlight: FlightRecord = {
  flightId: 'f1',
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
  arrAirport: 'John F. Kennedy International',
  arrCity: 'New York',
  arrCountry: 'United States',
  islandName: 'Greater Rockford',
  inGameRoute: 'EGLL -> KJFK',
  terminal: 'T3',
  cabinClassLabel: 'Upper Class / Premium / Economy',
  allowedClasses: [CabinClass.UPPER, CabinClass.PREMIUM, CabinClass.ECONOMY],
  inFlightAmenities: 'Bar & Wi-Fi',
  remarks: 'None',
  privateServerLink: null,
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
};

test('AC-3.1: renders 1200x480 PNG boarding passes for Upper, Premium, and Economy', async () => {
  const classes = [
    { cabinClass: CabinClass.UPPER, seatCode: '1A' },
    { cabinClass: CabinClass.PREMIUM, seatCode: '10C' },
    { cabinClass: CabinClass.ECONOMY, seatCode: '26F' },
  ];

  for (const item of classes) {
    const booking: BookingRecord = {
      userId: 'u99',
      username: 'CaptainFlyer',
      cabinClass: item.cabinClass,
      seatCode: item.seatCode,
      bookingRef: 'VS9K2M',
      bookedAt: 1750001000000,
    };

    const buf = await renderBoardingPass(sampleFlight, booking);
    assert.ok(Buffer.isBuffer(buf));
    assert.ok(buf.length > 5000);
    // PNG magic signature: 89 50 4E 47 0D 0A 1A 0A
    assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    // IHDR width (bytes 16..20) and height (bytes 20..24)
    assert.equal(buf.readUInt32BE(16), 1200);
    assert.equal(buf.readUInt32BE(20), 480);
  }
});
