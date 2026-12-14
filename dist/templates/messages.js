import { CabinClass, CrewRoleType, } from '../types/flight.js';
const DEFAULT_TEMPLATE_IDS = {
    roleBriefingPingId: '1576376016715259964',
    rolePassengerPingId: '1576376016689954960',
    channelRulesId: '1576527551063658526',
};
export const MIN_LEAD_TIME_SECONDS = 4 * 60 * 60; // 4 hours minimum
export function normalizeFlightNumber(raw) {
    return raw.trim().replace(/^vs/i, '').trim().toUpperCase();
}
export function normalizeIata(raw) {
    return raw.trim().toUpperCase();
}
export function isValidHttpUrl(raw) {
    try {
        const parsed = new URL(raw.trim());
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    }
    catch {
        return false;
    }
}
export function validateDepartureUnix(departureUnix, nowUnix = Math.floor(Date.now() / 1000), enforceLeadTime = true) {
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
export function stripCustomEmojis(text) {
    return text
        .replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, '')
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
}
export function formatEventName(flight) {
    return `Virgin Atlantic VS${flight.flightNumber} | ${flight.depIata} - ${flight.arrIata}`.slice(0, 100);
}
export function formatEventLocation(flight) {
    return `${flight.islandName} - Terminal ${flight.terminal}`.slice(0, 100);
}
export function formatThreadName(flight) {
    return `VS${flight.flightNumber} | ${flight.depIata}-${flight.arrIata} Crew Briefing`.slice(0, 100);
}
export function formatCabinClassName(cabinClass) {
    switch (cabinClass) {
        case CabinClass.UPPER:
            return 'Upper Class';
        case CabinClass.PREMIUM:
            return 'Premium';
        case CabinClass.ECONOMY:
            return 'Economy';
    }
}
export function generateBookingRef(existingRefs = new Set()) {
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
export function assignNextSeat(cabinClass, occupiedSeats) {
    const occupied = new Set(Array.from(occupiedSeats, (s) => s.toUpperCase()));
    if (cabinClass === CabinClass.UPPER) {
        const letters = ['A', 'K'];
        for (let row = 1; row <= 12; row++) {
            for (const col of letters) {
                const seat = `${row}${col}`;
                if (!occupied.has(seat))
                    return seat;
            }
        }
    }
    else if (cabinClass === CabinClass.PREMIUM) {
        const letters = ['A', 'C', 'H', 'K'];
        for (let row = 10; row <= 25; row++) {
            for (const col of letters) {
                const seat = `${row}${col}`;
                if (!occupied.has(seat))
                    return seat;
            }
        }
    }
    else {
        const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
        for (let row = 26; row <= 80; row++) {
            for (const col of letters) {
                const seat = `${row}${col}`;
                if (!occupied.has(seat))
                    return seat;
            }
        }
    }
    return `${cabinClass[0]}${occupied.size + 1}`;
}
function groupCrewMentions(crew) {
    const fd = crew.filter((c) => c.roleType === CrewRoleType.FLIGHT_DECK);
    const cc = crew.filter((c) => c.roleType === CrewRoleType.CABIN_CREW);
    const gc = crew.filter((c) => c.roleType === CrewRoleType.GROUND_CREW);
    const backup = crew.filter((c) => c.roleType === CrewRoleType.BACKUP);
    const fmt = (list) => list.length > 0 ? list.map((c) => `<@${c.userId}>`).join(', ') : 'None';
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
export function renderBriefingMessage(flight, crew, ids = DEFAULT_TEMPLATE_IDS) {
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
        `<:icon21:1576521232457662495> Flight Deck (${grouped.fdCount}/2): ${grouped.fdMentions}`,
        `<:icon21:1576521232457662495> Cabin Crew (${grouped.ccCount}/2): ${grouped.ccMentions}`,
        `<:icon21:1576521232457662495> Ground Crew (${grouped.gcCount}/2): ${grouped.gcMentions}`,
        ``,
        `Backup Staff: ${grouped.backupMentions}`,
        `Event Link: ${eventLink}`,
    ].join('\n');
}
export function renderFlightBoardMessage(flight, ids = DEFAULT_TEMPLATE_IDS) {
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
export function renderEventDescription(flight) {
    const arrAirport = stripCustomEmojis(flight.arrAirport);
    const depAirport = stripCustomEmojis(flight.depAirport);
    const depCity = stripCustomEmojis(flight.depCity);
    const depCountry = stripCustomEmojis(flight.depCountry);
    const arrCity = stripCustomEmojis(flight.arrCity);
    const arrCountry = stripCustomEmojis(flight.arrCountry);
    const aircraft = stripCustomEmojis(flight.aircraft);
    const amenities = stripCustomEmojis(flight.inFlightAmenities);
    const text = [
        `**Hello!** Virgin Atlantic Flight **${flight.flightNumber}** has been scheduled for its departure to **${arrAirport}**. Please check below for more information!`,
        ``,
        `> **Departure:** ${depAirport}, ${depCity}, ${depCountry}`,
        `> **Arrival:** ${arrAirport}, ${arrCity}, ${arrCountry}`,
        `> **Aircraft:** ${aircraft}`,
        `> **In-Flight Amenities:** ${amenities}`,
        `> **Flight Host:** <@${flight.hostId}>`,
        ``,
        `Virgin Atlantic - See the world differently`,
        `A proud member of SkyTeam`,
    ].join('\n');
    return text.slice(0, 1000);
}
export function renderFlightReminderMessage(flight, ids = DEFAULT_TEMPLATE_IDS) {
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
export function renderFlightUpdateMessage(flight, actionType, reason, newUnix) {
    const newTimeLine = actionType !== 'Cancelled' && newUnix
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
export function renderFlightAnnouncementMessage(flight, linkClosed = false, ids = DEFAULT_TEMPLATE_IDS) {
    const linkCloseUnix = flight.linkCloseUnix ?? flight.departureUnix + 600;
    const linkLine = linkClosed
        ? `<:icon16:1576521117588394014> **Private Server Link Closed**`
        : `<:icon16:1576521117588394014> [Private Server Link](${flight.privateServerLink}) - Closes <t:${linkCloseUnix}:R>`;
    return [
        `-# <:icon20:1576521211884867685> <@&${ids.rolePassengerPingId}> `,
        ``,
        `> <:icon7:1576520882556244018> **Dear Passengers**, Flight **Virgin Atlantic ${flight.flightNumber}** has commenced check-in at **${flight.islandName}, ${flight.depAirport}**. Please proceed to terminal **${flight.terminal}** for check-in.`,
        ``,
        `> <:icon21:1576521232457662495> Please ensure that you follow the rules at <#${ids.channelRulesId}> to help ensure a safe and smooth journey.`,
        ``,
        linkLine,
        ``,
        `-# <:VirginAtlantic169banner:1576520546907070484>  <:virgin1:1576909537095581706><:virgin2:1576909519307407550><:virgin3:1576909502794567771> - See the world differently`,
        `-# <:skyteam:1576526500402954315>  A proud member of SkyTeam`,
    ].join('\n');
}
export function renderFlightLogMessage(flight, crew, totalPax, flightRating, remarksOverride, ids = DEFAULT_TEMPLATE_IDS) {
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
        `<:icon21:1576521232457662495> Flight Deck: ${grouped.fdMentions}`,
        `<:icon21:1576521232457662495> Cabin Crew: ${grouped.ccMentions}`,
        `<:icon21:1576521232457662495> Ground Crew: ${grouped.gcMentions}`,
    ].join('\n');
}
