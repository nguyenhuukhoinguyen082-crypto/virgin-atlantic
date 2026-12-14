import { CrewRoleType, FlightStatus, } from '../types/flight.js';
import { assignNextSeat, generateBookingRef } from '../templates/messages.js';
const FLIGHTS_COLLECTION = 'flights';
const MAX_MAIN_ROLE_SLOTS = 2;
export function evaluateCrewClaimState(existingCrew, userId, targetRole) {
    const existing = existingCrew.find((c) => c.userId === userId);
    if (existing) {
        return { outcome: 'ALREADY_CLAIMED', existingRole: existing.roleType };
    }
    const currentCount = existingCrew.filter((c) => c.roleType === targetRole).length;
    if (currentCount < MAX_MAIN_ROLE_SLOTS) {
        return { outcome: 'CLAIMED', roleType: targetRole };
    }
    return { outcome: 'BACKUP', intendedRole: targetRole };
}
export function evaluateCrewRemovalState(existingCrew, userId) {
    const target = existingCrew.find((c) => c.userId === userId);
    if (!target) {
        return {
            removed: false,
            removedRole: null,
            promotedUserId: null,
            promotedRole: null,
        };
    }
    let promotedUserId = null;
    let promotedRole = null;
    if (target.roleType === CrewRoleType.FLIGHT_DECK ||
        target.roleType === CrewRoleType.CABIN_CREW ||
        target.roleType === CrewRoleType.GROUND_CREW) {
        const freedRole = target.roleType;
        const candidates = existingCrew
            .filter((c) => c.userId !== userId &&
            c.roleType === CrewRoleType.BACKUP &&
            c.intendedRole === freedRole)
            .sort((a, b) => a.claimedAt - b.claimedAt);
        if (candidates.length > 0) {
            promotedUserId = candidates[0].userId;
            promotedRole = freedRole;
        }
    }
    return {
        removed: true,
        removedRole: target.roleType,
        promotedUserId,
        promotedRole,
    };
}
export async function createFlight(db, input) {
    const docRef = db.collection(FLIGHTS_COLLECTION).doc();
    const now = Date.now();
    const record = {
        flightId: docRef.id,
        ...input,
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
        createdAt: now,
        updatedAt: now,
    };
    await docRef.set(record);
    return record;
}
export async function getFlight(db, flightId) {
    const snap = await db.collection(FLIGHTS_COLLECTION).doc(flightId).get();
    if (!snap.exists) {
        return null;
    }
    return snap.data();
}
export async function updateFlight(db, flightId, patch) {
    const docRef = db.collection(FLIGHTS_COLLECTION).doc(flightId);
    await docRef.update({
        ...patch,
        updatedAt: Date.now(),
    });
    const updated = await docRef.get();
    return updated.exists ? updated.data() : null;
}
export async function getCrewList(db, flightId) {
    const snap = await db
        .collection(FLIGHTS_COLLECTION)
        .doc(flightId)
        .collection('crew')
        .get();
    return snap.docs
        .map((d) => d.data())
        .sort((a, b) => a.claimedAt - b.claimedAt);
}
export async function getBookingsList(db, flightId) {
    const snap = await db
        .collection(FLIGHTS_COLLECTION)
        .doc(flightId)
        .collection('bookings')
        .get();
    return snap.docs
        .map((d) => d.data())
        .sort((a, b) => a.bookedAt - b.bookedAt);
}
export async function getActiveFlights(db) {
    const snap = await db
        .collection(FLIGHTS_COLLECTION)
        .where('status', 'in', [
        FlightStatus.SCHEDULED,
        FlightStatus.DELAYED,
        FlightStatus.RESCHEDULED,
        FlightStatus.CHECKIN_OPEN,
    ])
        .get();
    return snap.docs.map((d) => d.data());
}
export async function claimCrewAtomic(db, flightId, userId, targetRole) {
    const flightRef = db.collection(FLIGHTS_COLLECTION).doc(flightId);
    const crewCol = flightRef.collection('crew');
    return db.runTransaction(async (tx) => {
        const crewSnap = await tx.get(crewCol);
        const existingCrew = crewSnap.docs
            .map((d) => d.data())
            .sort((a, b) => a.claimedAt - b.claimedAt);
        const decision = evaluateCrewClaimState(existingCrew, userId, targetRole);
        if (decision.outcome === 'ALREADY_CLAIMED') {
            return { ...decision, crew: existingCrew };
        }
        const newRecord = {
            userId,
            roleType: decision.outcome === 'CLAIMED' ? decision.roleType : CrewRoleType.BACKUP,
            intendedRole: decision.outcome === 'BACKUP' ? decision.intendedRole : null,
            claimedAt: Date.now(),
        };
        tx.set(crewCol.doc(userId), newRecord);
        return {
            ...decision,
            crew: [...existingCrew, newRecord],
        };
    });
}
export async function removeCrewAtomic(db, flightId, userId) {
    const flightRef = db.collection(FLIGHTS_COLLECTION).doc(flightId);
    const crewCol = flightRef.collection('crew');
    return db.runTransaction(async (tx) => {
        const crewSnap = await tx.get(crewCol);
        const existingCrew = crewSnap.docs
            .map((d) => d.data())
            .sort((a, b) => a.claimedAt - b.claimedAt);
        const decision = evaluateCrewRemovalState(existingCrew, userId);
        if (!decision.removed) {
            return { ...decision, crew: existingCrew };
        }
        tx.delete(crewCol.doc(userId));
        let nextCrew = existingCrew.filter((c) => c.userId !== userId);
        if (decision.promotedUserId && decision.promotedRole) {
            tx.update(crewCol.doc(decision.promotedUserId), {
                roleType: decision.promotedRole,
                intendedRole: null,
            });
            nextCrew = nextCrew.map((c) => c.userId === decision.promotedUserId
                ? { ...c, roleType: decision.promotedRole, intendedRole: null }
                : c);
        }
        return {
            ...decision,
            crew: nextCrew,
        };
    });
}
export async function createBookingAtomic(db, flightId, userId, username, cabinClass) {
    const flightRef = db.collection(FLIGHTS_COLLECTION).doc(flightId);
    const bookingsCol = flightRef.collection('bookings');
    return db.runTransaction(async (tx) => {
        const flightSnap = await tx.get(flightRef);
        if (!flightSnap.exists) {
            return { outcome: 'FLIGHT_CLOSED' };
        }
        const flight = flightSnap.data();
        if (flight.status === FlightStatus.LINK_CLOSED ||
            flight.status === FlightStatus.CANCELLED ||
            flight.status === FlightStatus.COMPLETED) {
            return { outcome: 'FLIGHT_CLOSED' };
        }
        const bookingsSnap = await tx.get(bookingsCol);
        const existingBookings = bookingsSnap.docs.map((d) => d.data());
        const existing = existingBookings.find((b) => b.userId === userId);
        if (existing) {
            return { outcome: 'ALREADY_BOOKED', booking: existing };
        }
        const occupiedSeats = existingBookings
            .filter((b) => b.cabinClass === cabinClass)
            .map((b) => b.seatCode);
        const existingRefs = new Set(existingBookings.map((b) => b.bookingRef));
        const booking = {
            userId,
            username,
            cabinClass,
            seatCode: assignNextSeat(cabinClass, occupiedSeats),
            bookingRef: generateBookingRef(existingRefs),
            bookedAt: Date.now(),
        };
        tx.set(bookingsCol.doc(userId), booking);
        return {
            outcome: 'BOOKED',
            booking,
            totalBookings: existingBookings.length + 1,
        };
    });
}
export async function deleteBookingAtomic(db, flightId, userId) {
    const flightRef = db.collection(FLIGHTS_COLLECTION).doc(flightId);
    const bookingsCol = flightRef.collection('bookings');
    return db.runTransaction(async (tx) => {
        const flightSnap = await tx.get(flightRef);
        if (!flightSnap.exists) {
            return { outcome: 'FLIGHT_CLOSED' };
        }
        const flight = flightSnap.data();
        if (flight.status === FlightStatus.CANCELLED ||
            flight.status === FlightStatus.COMPLETED) {
            return { outcome: 'FLIGHT_CLOSED' };
        }
        const bookingsSnap = await tx.get(bookingsCol);
        const existingBookings = bookingsSnap.docs.map((d) => d.data());
        const found = existingBookings.find((b) => b.userId === userId);
        if (!found) {
            return { outcome: 'NOT_FOUND' };
        }
        tx.delete(bookingsCol.doc(userId));
        return {
            outcome: 'CANCELLED',
            totalBookings: Math.max(0, existingBookings.length - 1),
        };
    });
}
