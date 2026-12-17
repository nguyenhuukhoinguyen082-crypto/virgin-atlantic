import {
  CabinClass,
  CrewRoleType,
  type CrewRecord,
  type FlightRecord,
} from '../types/flight.js';

export interface TemplateIds {
  roleBriefingPingId: string;
  rolePassengerPingId: string;
  channelRulesId: string;
}

const DEFAULT_TEMPLATE_IDS: TemplateIds = {
  roleBriefingPingId: '1576376016715259964',
  rolePassengerPingId: '1576376016689954960',
  channelRulesId: '1576527551063658526',
};

export const MIN_LEAD_TIME_SECONDS = 4 * 60 * 60; // 4 hours minimum

export function normalizeFlightNumber(raw: string): string {
  return raw.trim().replace(/^vs/i, '').trim().toUpperCase();
}

export function normalizeIata(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function validateDepartureUnix(
  departureUnix: number,
  nowUnix: number = Math.floor(Date.now() / 1000),
  enforceLeadTime: boolean = true,
): { valid: boolean; reason?: string } {
  if (!Number.isInteger(departureUnix) || departureUnix <= 0) {
    return { valid: false, reason: 'Departure timestamp must be a valid positive Unix integer (seconds).' };
  }
  if (enforceLeadTime && departureUnix < nowUnix + MIN_LEAD_TIME_SECONDS) {
    return {
      valid: false,
      reason: 'Flights must be scheduled at least 4 hours prior to departure.',
    };
  }
  if (!enforceLeadTime && departureUnix <= nowUnix) {
    return {
      valid: false,
      reason: 'Departure timestamp must be in the future.',
    };
  }
  return { valid: true };
}

export function stripCustomEmojis(text: string): string {
  return text
    .replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function formatEventName(flight: Pick<FlightRecord, 'flightNumber' | 'depIata' | 'arrIata'>): string {
  return `Virgin Atlantic VS${flight.flightNumber} | ${flight.depIata} - ${flight.arrIata}`.slice(0, 100);
}

export const EVENT_VC_CHANNEL_ID = '1576376018170814776';
export const EVENT_VC_URL = 'https://discord.com/channels/1576376016270655631/1576376018170814776';

export function formatEventLocation(): string {
  return EVENT_VC_URL;
}

export function formatThreadName(flight: Pick<FlightRecord, 'flightNumber' | 'depIata' | 'arrIata'>): string {
  return `VS${flight.flightNumber} | ${flight.depIata}-${flight.arrIata} Crew Briefing`.slice(0, 100);
}

export function formatCrewPanelHeader(
  flight: Pick<FlightRecord, 'flightNumber' | 'depIata' | 'arrIata'>,
): string {
  return `**Crew Role Claim Panel — VS${flight.flightNumber} (${flight.depIata} - ${flight.arrIata})**\nSelect your crew position below (max 2 per role; overflow automatically joins Backup Staff):`;
}

export function parseFlexibleTimeInput(
  raw: string,
  baseUnix: number = Math.floor(Date.now() / 1000),
): { unix: number | null; error?: string } {
  const trimmed = raw.trim();

  // Accept Discord timestamp tags: <t:1750020000>, <t:1750020000:F>, <t:1750020000:R>, etc.
  const discordTagMatch = /^<t:(\d+)(?::[tTdDfFR])?>$/.exec(trimmed);
  if (discordTagMatch) {
    const parsed = Number(discordTagMatch[1]);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
      return { unix: null, error: 'Discord timestamp tag must contain a valid positive Unix timestamp.' };
    }
    return { unix: parsed };
  }

  if (/^\d+$/.test(trimmed)) {
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
      return { unix: null, error: 'Unix timestamp must be a positive integer.' };
    }
    return { unix: parsed };
  }

  const relMatch = /^([+-])(\d+)\s*(s|sec|secs|m|min|mins|h|hr|hrs|d|day|days)$/i.exec(trimmed);
  if (relMatch) {
    const sign = relMatch[1] === '-' ? -1 : 1;
    const amount = Number(relMatch[2]);
    const unit = relMatch[3].toLowerCase();
    let multiplier = 60;
    if (unit.startsWith('s')) multiplier = 1;
    else if (unit.startsWith('m')) multiplier = 60;
    else if (unit.startsWith('h')) multiplier = 3600;
    else if (unit.startsWith('d')) multiplier = 86400;

    return { unix: baseUnix + sign * amount * multiplier };
  }

  return {
    unix: null,
    error: 'Enter a Discord timestamp (<t:1750020000:F>), Unix seconds (1750020000), or offset (+30m, +2h).',
  };
}

export function formatCabinClassName(cabinClass: CabinClass): string {
  switch (cabinClass) {
    case CabinClass.UPPER:
      return 'Upper Class';
    case CabinClass.PREMIUM:
      return 'Premium';
    case CabinClass.ECONOMY:
      return 'Economy';
  }
}

export function generateBookingRef(existingRefs: ReadonlySet<string> = new Set()): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 25; attempt++) {
    let code = 'VS';
    for (let i = 0; i < 4; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    if (!existingRefs.has(code)) {
      return code;
    }
  }
  return `VS${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

export function assignNextSeat(
  cabinClass: CabinClass,
  occupiedSeats: Iterable<string>,
): string {
  const occupied = new Set(Array.from(occupiedSeats, (s) => s.toUpperCase()));

  if (cabinClass === CabinClass.UPPER) {
    const letters = ['A', 'K'];
    for (let row = 1; row <= 12; row++) {
      for (const col of letters) {
        const seat = `${row}${col}`;
        if (!occupied.has(seat)) return seat;
      }
    }
  } else if (cabinClass === CabinClass.PREMIUM) {
    const letters = ['A', 'C', 'H', 'K'];
    for (let row = 10; row <= 25; row++) {
      for (const col of letters) {
        const seat = `${row}${col}`;
        if (!occupied.has(seat)) return seat;
      }
    }
  } else {
    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
    for (let row = 26; row <= 80; row++) {
      for (const col of letters) {
        const seat = `${row}${col}`;
        if (!occupied.has(seat)) return seat;
      }
    }
  }

  return `${cabinClass[0]}${occupied.size + 1}`;
}

function groupCrewMentions(crew: readonly CrewRecord[]): {
  fdCount: number;
  ccCount: number;
  gcCount: number;
  fdMentions: string;
  ccMentions: string;
  gcMentions: string;
  backupMentions: string;
} {
  const fd = crew.filter((c) => c.roleType === CrewRoleType.FLIGHT_DECK);
  const cc = crew.filter((c) => c.roleType === CrewRoleType.CABIN_CREW);
  const gc = crew.filter((c) => c.roleType === CrewRoleType.GROUND_CREW);
  const backup = crew.filter((c) => c.roleType === CrewRoleType.BACKUP);

  const fmt = (list: readonly CrewRecord[]): string =>
    list.length > 0 ? list.map((c) => `<@${c.userId}>`).join(', ') : 'None';

  return {
    fdCount: fd.length,
    ccCount: cc.length,
    gcCount: gc.length,
    fdMentions: fmt(fd),
    ccMentions: fmt(cc),
    gcMentions: fmt(gc),
    backupMentions: fmt(backup),
  };
}

export function renderBriefingMessage(
  flight: FlightRecord,
  crew: readonly CrewRecord[],
  ids: TemplateIds = DEFAULT_TEMPLATE_IDS,
): string {
  const grouped = groupCrewMentions(crew);
  const eventLink = flight.eventLink ?? 'Pending';

  return [
    `Callsign: ${flight.callsign}`,
    `Aircraft: ${flight.aircraft}`,
    `Time: <t:${flight.departureUnix}:F> (<t:${flight.departureUnix}:R>)`,
    `Route: ${flight.depIata} - ${flight.arrIata}`,
    `In-Game Route: ${flight.inGameRoute}`,
    `Remarks: ${flight.remarks || 'None'}`,
    `Ping: <@&${ids.roleBriefingPingId}> `,
    ``,
    `<:icon21:1582838642152312933> Flight Deck (${grouped.fdCount}/2): ${grouped.fdMentions}`,
    `<:icon21:1582838642152312933> Cabin Crew (${grouped.ccCount}/2): ${grouped.ccMentions}`,
    `<:icon21:1582838642152312933> Ground Crew (${grouped.gcCount}/2): ${grouped.gcMentions}`,
    ``,
    `Backup Staff: ${grouped.backupMentions}`,
    `Event Link: ${eventLink}`,
  ].join('\n');
}

export function renderFlightBoardMessage(
  flight: FlightRecord,
  ids: TemplateIds = DEFAULT_TEMPLATE_IDS,
): string {
  const eventLink = flight.eventLink ?? 'https://discord.com';

  return [
    `<:VirginAtlantic169banner:1576520546907070484> **VS${flight.flightNumber} - ${flight.depIata} <:icon3:1576520773672243310> ${flight.arrIata}**`,
    `-# <:icon20:1576521211884867685> <@&${ids.rolePassengerPingId}> `,
    ``,
    `> <:icon7:1576520882556244018> | **Departure:** ${flight.depAirport} (${flight.depIata})`,
    `> <:icon2:1576520730579968181> | **Arrival:** ${flight.arrAirport} (${flight.arrIata})`,
    `> <:icon:1576520612011184280> | **Aircraft:** ${flight.aircraft}`,
    `> <:Red_App_Icon_with_White_Seat_Sym:1576577466192105482> | **Cabin Class:** ${flight.cabinClassLabel}`,
    `> <:icon23:1576571821145194517> | **Check-In Time:** <t:${flight.departureUnix}:F> (<t:${flight.departureUnix}:R>)`,
    ``,
    `> <:downloadremovebgpreview:1576579776527736942> | **[Flight Card](${eventLink})**`,
    ``,
    `-# <:VirginAtlantic169banner:1576520546907070484>  <:virgin1:1576909537095581706><:virgin2:1576909519307407550><:virgin3:1576909502794567771> - See the world differently`,
    `-# <:skyteam:1576526500402954315> **A Proud Member of Skyteam**`,
  ].join('\n');
}

export function renderEventDescription(flight: FlightRecord): string {
  const arrAirport = stripCustomEmojis(flight.arrAirport);
  const depAirport = stripCustomEmojis(flight.depAirport);
  const depCity = stripCustomEmojis(flight.depCity);
  const depCountry = stripCustomEmojis(flight.depCountry);
  const arrCity = stripCustomEmojis(flight.arrCity);
  const arrCountry = stripCustomEmojis(flight.arrCountry);
  const aircraft = stripCustomEmojis(flight.aircraft);
  const amenities = stripCustomEmojis(flight.inFlightAmenities);

  const text = [
    `<:icon8:1576520912579072032> **Hello!** Virgin Atlantic Flight **${flight.flightNumber}** Has been scheduled for its departure to **${arrAirport}**. Please check below for more information!`,
    ``,
    `> <:icon7:1576520882556244018> | **Departure:** ${depAirport}, ${depCity}, ${depCountry}`,
    `> <:icon2:1576520730579968181> | **Arrival:** ${arrAirport}, ${arrCity}, ${arrCountry}`,
    `> <:icon:1576520612011184280> | **Aircraft:** ${aircraft}`,
    `> <:inflightamenities:1576602753273434272> | **In-Flight Amenities:** ${amenities}`,
    `> <:host:1576600706662662297> | **Flight Host:** <@${flight.hostId}>`,
    ``,
    `-# <:VirginAtlantic169banner:1576520546907070484>  <:virgin1:1576909537095581706><:virgin2:1576909519307407550><:virgin3:1576909502794567771> - See the world differently`,
    `-# <:skyteam:1576526500402954315>  A proud member of SkyTeam`,
  ].join('\n');

  return text.slice(0, 1000);
}

export function renderFlightReminderMessage(
  flight: FlightRecord,
  ids: TemplateIds = DEFAULT_TEMPLATE_IDS,
): string {
  return [
    `# <:icon23:1576571821145194517> Flight Reminder`,
    `-# <:icon20:1576521211884867685> <@&${ids.rolePassengerPingId}> `,
    ``,
    `> **Dear Passengers**, Flight Virgin Atlantic ${flight.flightNumber} is departing <t:${flight.departureUnix}:R>. Please check the event card for more information!`,
    ``,
    `-# <:VirginAtlantic169banner:1576520546907070484>  <:virgin1:1576909537095581706><:virgin2:1576909519307407550><:virgin3:1576909502794567771> - See the world differently`,
    `-# <:skyteam:1576526500402954315>  A proud member of SkyTeam`,
  ].join('\n');
}

export function renderFlightUpdateMessage(
  flight: FlightRecord,
  actionType: 'Cancelled' | 'Delayed' | 'Rescheduled',
  reason: string,
  newUnix?: number,
): string {
  const newTimeLine =
    actionType !== 'Cancelled' && newUnix
      ? ` New departure time: <t:${newUnix}:F> (<t:${newUnix}:R>).`
      : '';

  return [
    `# <:icon9:1576520937728245770> Flight Update`,
    ``,
    `> **Dear Passengers**, Flight **Virgin Atlantic ${flight.flightNumber}** has been **${actionType}**, this was caused by **${reason}**.${newTimeLine} We sincerely apologize for this issue and we hope to see you on our future flights.`,
    ``,
    `-# <:VirginAtlantic169banner:1576520546907070484>  <:virgin1:1576909537095581706><:virgin2:1576909519307407550><:virgin3:1576909502794567771> - See the world differently`,
    `-# <:skyteam:1576526500402954315>  A proud member of SkyTeam`,
  ].join('\n');
}

export function renderFlightAnnouncementMessage(
  flight: FlightRecord,
  linkClosed: boolean = false,
  ids: TemplateIds = DEFAULT_TEMPLATE_IDS,
): string {
  const linkCloseUnix = flight.linkCloseUnix ?? flight.departureUnix + 600;
  const linkLine = linkClosed
    ? `<:icon16:1576521117588394014> **Private Server Link Closed**`
    : `<:icon16:1576521117588394014> [Private Server Link](${flight.privateServerLink}) - Closes <t:${linkCloseUnix}:R>`;

  return [
    `-# <:icon20:1576521211884867685> <@&${ids.rolePassengerPingId}> `,
    ``,
    `> <:icon7:1576520882556244018> **Dear Passengers**, Flight **Virgin Atlantic ${flight.flightNumber}** has commenced check-in at **${flight.islandName}, ${flight.depAirport}**. Please proceed to terminal **${flight.terminal}** for check-in.`,
    ``,
    `> <:icon21:1582838642152312933> Please ensure that you follow the rules at <#${ids.channelRulesId}> to help ensure a safe and smooth journey.`,
    ``,
    linkLine,
    ``,
    `-# <:VirginAtlantic169banner:1576520546907070484>  <:virgin1:1576909537095581706><:virgin2:1576909519307407550><:virgin3:1576909502794567771> - See the world differently`,
    `-# <:skyteam:1576526500402954315>  A proud member of SkyTeam`,
  ].join('\n');
}

export function renderFlightLogMessage(
  flight: FlightRecord,
  crew: readonly CrewRecord[],
  totalPax: number,
  flightRating: string,
  remarksOverride?: string,
  ids: TemplateIds = DEFAULT_TEMPLATE_IDS,
): string {
  const grouped = groupCrewMentions(crew);
  const finalRemarks = remarksOverride?.trim() || flight.remarks || 'None';

  return [
    `Callsign: ${flight.callsign}`,
    `Aircraft: ${flight.aircraft}`,
    `Time: <t:${flight.departureUnix}:F>`,
    `Route: ${flight.depIata} - ${flight.arrIata}`,
    `In-Game Route: ${flight.inGameRoute}`,
    `Remarks: ${finalRemarks}`,
    `Ping: <@&${ids.roleBriefingPingId}>`,
    `Total Pax: ${totalPax}`,
    `Flight Rating: ${flightRating}`,
    ``,
    `<:icon21:1582838642152312933> Flight Deck: ${grouped.fdMentions}`,
    `<:icon21:1582838642152312933> Cabin Crew: ${grouped.ccMentions}`,
    `<:icon21:1582838642152312933> Ground Crew: ${grouped.gcMentions}`,
  ].join('\n');
}
