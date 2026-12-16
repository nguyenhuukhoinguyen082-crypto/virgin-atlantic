import type { Firestore } from 'firebase-admin/firestore';
import {
  CabinClass,
  CrewRoleType,
  FlightStatus,
  type BookingRecord,
  type CreateFlightInput,
  type CrewRecord,
  type FlightRecord,
  type MainCrewRole,
} from '../types/flight.js';
import { assignNextSeat, generateBookingRef } from '../templates/messages.js';

const FLIGHTS_COLLECTION = 'flights';
const MAX_MAIN_ROLE_SLOTS = 2;

export type CrewClaimOutcome =
  | { outcome: 'ALREADY_CLAIMED'; existingRole: CrewRoleType }
  | { outcome: 'CLAIMED'; roleType: MainCrewRole }
  | { outcome: 'BACKUP'; intendedRole: MainCrewRole };

export interface CrewRemovalOutcome {
  removed: boolean;
  removedRole: CrewRoleType | null;
  promotedUserId: string | null;
  promotedRole: MainCrewRole | null;
}

export type BookingCreateOutcome =
  | { outcome: 'FLIGHT_CLOSED' }
  | { outcome: 'ALREADY_BOOKED'; booking: BookingRecord }
  | { outcome: 'BOOKED'; booking: BookingRecord; totalBookings: number };

export type BookingCancelOutcome =
  | { outcome: 'FLIGHT_CLOSED' }
  | { outcome: 'NOT_FOUND' }
  | { outcome: 'CANCELLED'; totalBookings: number };

export function evaluateCrewClaimState(
  existingCrew: readonly CrewRecord[],
  userId: string,
  targetRole: MainCrewRole,
): CrewClaimOutcome {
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

export function evaluateCrewRemovalState(
  existingCrew: readonly CrewRecord[],
  userId: string,
): CrewRemovalOutcome {
  const target = existingCrew.find((c) => c.userId === userId);
  if (!target) {
    return {
      removed: false,
      removedRole: null,
      promotedUserId: null,
      promotedRole: null,
    };
  }

  let promotedUserId: string | null = null;
  let promotedRole: MainCrewRole | null = null;

  if (
    target.roleType === CrewRoleType.FLIGHT_DECK ||
    target.roleType === CrewRoleType.CABIN_CREW ||
    target.roleType === CrewRoleType.GROUND_CREW
  ) {
    const freedRole = target.roleType;
    const candidates = existingCrew
      .filter(
        (c) =>
          c.userId !== userId &&
          c.roleType === CrewRoleType.BACKUP &&
          c.intendedRole === freedRole,
      )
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

export async function createFlight(
  db: Firestore,
  input: CreateFlightInput,
): Promise<FlightRecord> {
  const docRef = db.collection(FLIGHTS_COLLECTION).doc();
  const now = Date.now();
  const record: FlightRecord = {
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
    cancelNoticeMsgId: null,
    cancelNoticeDeleteAtUnix: null,
    cancelNoticeDeleted: false,
    createdAt: now,
    updatedAt: now,
  };

  await docRef.set(record);
  return record;
}

export async function getFlight(
  db: Firestore,
  flightId: string,
): Promise<FlightRecord | null> {
  const snap = await db.collection(FLIGHTS_COLLECTION).doc(flightId).get();
  if (!snap.exists) {
    return null;
  }
  return snap.data() as FlightRecord;
}

export async function updateFlight(
  db: Firestore,
  flightId: string,
  patch: Partial<Omit<FlightRecord, 'flightId' | 'createdAt'>>,
): Promise<FlightRecord | null> {
  const docRef = db.collection(FLIGHTS_COLLECTION).doc(flightId);
  await docRef.update({
    ...patch,
    updatedAt: Date.now(),
  });
  const updated = await docRef.get();
  return updated.exists ? (updated.data() as FlightRecord) : null;
}

export async function getCrewList(
  db: Firestore,
  flightId: string,
): Promise<CrewRecord[]> {
  const snap = await db
    .collection(FLIGHTS_COLLECTION)
    .doc(flightId)
    .collection('crew')
    .get();

  return snap.docs
    .map((d) => d.data() as CrewRecord)
    .sort((a, b) => a.claimedAt - b.claimedAt);
}

export async function getBookingsList(
  db: Firestore,
  flightId: string,
): Promise<BookingRecord[]> {
  const snap = await db
    .collection(FLIGHTS_COLLECTION)
    .doc(flightId)
    .collection('bookings')
    .get();

  return snap.docs
    .map((d) => d.data() as BookingRecord)
    .sort((a, b) => a.bookedAt - b.bookedAt);
}

export async function getActiveFlights(db: Firestore): Promise<FlightRecord[]> {
  const snap = await db
    .collection(FLIGHTS_COLLECTION)
    .where('status', 'in', [
      FlightStatus.SCHEDULED,
      FlightStatus.DELAYED,
      FlightStatus.RESCHEDULED,
      FlightStatus.CHECKIN_OPEN,
    ])
    .get();

  return snap.docs.map((d) => d.data() as FlightRecord);
}

export async function getPendingCancelNoticeFlights(db: Firestore): Promise<FlightRecord[]> {
  const snap = await db
    .collection(FLIGHTS_COLLECTION)
    .where('status', '==', FlightStatus.CANCELLED)
    .get();

  return snap.docs
    .map((d) => d.data() as FlightRecord)
    .filter(
      (f) =>
        Boolean(f.cancelNoticeMsgId) &&
        !f.cancelNoticeDeleted &&
        typeof f.cancelNoticeDeleteAtUnix === 'number',
    );
}

export async function claimCrewAtomic(
  db: Firestore,
  flightId: string,
  userId: string,
  targetRole: MainCrewRole,
): Promise<CrewClaimOutcome & { crew: CrewRecord[] }> {
  const flightRef = db.collection(FLIGHTS_COLLECTION).doc(flightId);
  const crewCol = flightRef.collection('crew');

  return db.runTransaction(async (tx) => {
    const crewSnap = await tx.get(crewCol);
    const existingCrew = crewSnap.docs
      .map((d) => d.data() as CrewRecord)
      .sort((a, b) => a.claimedAt - b.claimedAt);

    const decision = evaluateCrewClaimState(existingCrew, userId, targetRole);
    if (decision.outcome === 'ALREADY_CLAIMED') {
      return { ...decision, crew: existingCrew };
    }

    const newRecord: CrewRecord = {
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

export async function removeCrewAtomic(
  db: Firestore,
  flightId: string,
  userId: string,
): Promise<CrewRemovalOutcome & { crew: CrewRecord[] }> {
  const flightRef = db.collection(FLIGHTS_COLLECTION).doc(flightId);
  const crewCol = flightRef.collection('crew');

  return db.runTransaction(async (tx) => {
    const crewSnap = await tx.get(crewCol);
    const existingCrew = crewSnap.docs
      .map((d) => d.data() as CrewRecord)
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
      nextCrew = nextCrew.map((c) =>
        c.userId === decision.promotedUserId
          ? { ...c, roleType: decision.promotedRole!, intendedRole: null }
          : c,
      );
    }

    return {
      ...decision,
      crew: nextCrew,
    };
  });
}

export async function adminAssignCrewAtomic(
  db: Firestore,
  flightId: string,
  userId: string,
  targetRole: CrewRoleType,
): Promise<{ status: 'ASSIGNED' | 'SLOT_FULL'; crew: CrewRecord[] }> {
  const crewCol = db.collection(FLIGHTS_COLLECTION).doc(flightId).collection('crew');
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(crewCol);
    const existing = snap.docs
      .map((d) => d.data() as CrewRecord)
      .sort((a, b) => a.claimedAt - b.claimedAt);

    if (targetRole !== CrewRoleType.BACKUP) {
      const count = existing.filter(
        (c) => c.roleType === targetRole && c.userId !== userId,
      ).length;
      if (count >= MAX_MAIN_ROLE_SLOTS) {
        return { status: 'SLOT_FULL', crew: existing };
      }
    }

    const record: CrewRecord = {
      userId,
      roleType: targetRole,
      intendedRole: null,
      claimedAt: Date.now(),
    };
    tx.set(crewCol.doc(userId), record);

    const nextCrew = [...existing.filter((c) => c.userId !== userId), record].sort(
      (a, b) => a.claimedAt - b.claimedAt,
    );
    return { status: 'ASSIGNED', crew: nextCrew };
  });
}

export async function createBookingAtomic(
  db: Firestore,
  flightId: string,
  userId: string,
  username: string,
  cabinClass: CabinClass,
): Promise<BookingCreateOutcome> {
  const flightRef = db.collection(FLIGHTS_COLLECTION).doc(flightId);
  const bookingsCol = flightRef.collection('bookings');

  return db.runTransaction(async (tx) => {
    const flightSnap = await tx.get(flightRef);
    if (!flightSnap.exists) {
      return { outcome: 'FLIGHT_CLOSED' };
    }
    const flight = flightSnap.data() as FlightRecord;
    if (
      flight.status === FlightStatus.LINK_CLOSED ||
      flight.status === FlightStatus.CANCELLED ||
      flight.status === FlightStatus.COMPLETED
    ) {
      return { outcome: 'FLIGHT_CLOSED' };
    }

    const bookingsSnap = await tx.get(bookingsCol);
    const existingBookings = bookingsSnap.docs.map((d) => d.data() as BookingRecord);

    const existing = existingBookings.find((b) => b.userId === userId);
    if (existing) {
      return { outcome: 'ALREADY_BOOKED', booking: existing };
    }

    const occupiedSeats = existingBookings
      .filter((b) => b.cabinClass === cabinClass)
      .map((b) => b.seatCode);
    const existingRefs = new Set(existingBookings.map((b) => b.bookingRef));

    const booking: BookingRecord = {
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

export async function deleteBookingAtomic(
  db: Firestore,
  flightId: string,
  userId: string,
): Promise<BookingCancelOutcome> {
  const flightRef = db.collection(FLIGHTS_COLLECTION).doc(flightId);
  const bookingsCol = flightRef.collection('bookings');

  return db.runTransaction(async (tx) => {
    const flightSnap = await tx.get(flightRef);
    if (!flightSnap.exists) {
      return { outcome: 'FLIGHT_CLOSED' };
    }
    const flight = flightSnap.data() as FlightRecord;
    if (
      flight.status === FlightStatus.CANCELLED ||
      flight.status === FlightStatus.COMPLETED
    ) {
      return { outcome: 'FLIGHT_CLOSED' };
    }

    const bookingsSnap = await tx.get(bookingsCol);
    const existingBookings = bookingsSnap.docs.map((d) => d.data() as BookingRecord);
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

export async function adminUpdateBookingClassAtomic(
  db: Firestore,
  flightId: string,
  targetUserId: string,
  newClass: CabinClass,
): Promise<{ status: 'NOT_FOUND' | 'UPDATED'; booking?: BookingRecord }> {
  const bookingsCol = db.collection(FLIGHTS_COLLECTION).doc(flightId).collection('bookings');

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(bookingsCol);
    const existing = snap.docs.map((d) => d.data() as BookingRecord);
    const target = existing.find((b) => b.userId === targetUserId);
    if (!target) {
      return { status: 'NOT_FOUND' };
    }

    if (target.cabinClass === newClass) {
      return { status: 'UPDATED', booking: target };
    }

    const occupied = existing
      .filter((b) => b.cabinClass === newClass && b.userId !== targetUserId)
      .map((b) => b.seatCode);
    const nextSeat = assignNextSeat(newClass, occupied);

    const updated: BookingRecord = {
      ...target,
      cabinClass: newClass,
      seatCode: nextSeat,
    };
    tx.update(bookingsCol.doc(targetUserId), {
      cabinClass: newClass,
      seatCode: nextSeat,
    });
    return { status: 'UPDATED', booking: updated };
  });
}
