export enum FlightStatus {
  SCHEDULED = 'SCHEDULED',
  DELAYED = 'DELAYED',
  RESCHEDULED = 'RESCHEDULED',
  CHECKIN_OPEN = 'CHECKIN_OPEN',
  LINK_CLOSED = 'LINK_CLOSED',
  CANCELLED = 'CANCELLED',
  COMPLETED = 'COMPLETED',
}

export enum CrewRoleType {
  FLIGHT_DECK = 'FLIGHT_DECK',
  CABIN_CREW = 'CABIN_CREW',
  GROUND_CREW = 'GROUND_CREW',
  BACKUP = 'BACKUP',
}

export type MainCrewRole =
  | CrewRoleType.FLIGHT_DECK
  | CrewRoleType.CABIN_CREW
  | CrewRoleType.GROUND_CREW;

export enum CabinClass {
  UPPER = 'UPPER',
  PREMIUM = 'PREMIUM',
  ECONOMY = 'ECONOMY',
}

export interface FlightRecord {
  flightId: string;
  flightNumber: string;
  callsign: string;
  hostId: string;
  aircraft: string;
  departureUnix: number;
  depIata: string;
  depAirport: string;
  depCity: string;
  depCountry: string;
  arrIata: string;
  arrAirport: string;
  arrCity: string;
  arrCountry: string;
  islandName: string;
  inGameRoute: string;
  terminal: string;
  cabinClassLabel: string;
  allowedClasses: CabinClass[];
  inFlightAmenities: string;
  remarks: string;
  privateServerLink: string | null;
  status: FlightStatus;

  // Scheduler flags
  reminderSent: boolean;
  staffPingSent: boolean;
  announcementSent: boolean;
  linkClosedSent: boolean;
  missingLinkNotified: boolean;
  linkCloseUnix: number | null;

  // Discord entity IDs
  eventId: string | null;
  eventLink: string | null;
  briefingMsgId: string | null;
  briefingThreadId: string | null;
  crewPanelMsgId: string | null;
  boardMsgId: string | null;
  reminderMsgId: string | null;
  announcementMsgId: string | null;
  hostDmMsgId: string | null;

  // Completion / Status audit & 24h Cancel notice cleanup
  totalPax: number | null;
  flightRating: string | null;
  statusReason: string | null;
  cancelNoticeMsgId?: string | null;
  cancelNoticeDeleteAtUnix?: number | null;
  cancelNoticeDeleted?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface CreateFlightInput {
  flightNumber: string;
  callsign: string;
  hostId: string;
  aircraft: string;
  departureUnix: number;
  depIata: string;
  depAirport: string;
  depCity: string;
  depCountry: string;
  arrIata: string;
  arrAirport: string;
  arrCity: string;
  arrCountry: string;
  islandName: string;
  inGameRoute: string;
  terminal: string;
  cabinClassLabel: string;
  allowedClasses: CabinClass[];
  inFlightAmenities: string;
  remarks: string;
  privateServerLink: string | null;
}

export interface CrewRecord {
  userId: string;
  roleType: CrewRoleType;
  intendedRole: MainCrewRole | null;
  claimedAt: number;
}

export interface BookingRecord {
  userId: string;
  username: string;
  cabinClass: CabinClass;
  seatCode: string;
  bookingRef: string;
  bookedAt: number;
}
