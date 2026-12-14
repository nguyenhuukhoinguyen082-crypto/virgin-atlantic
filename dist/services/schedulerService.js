import { FlightStatus } from '../types/flight.js';
import { logger } from '../utils/logger.js';
import { getActiveFlights, getBookingsList, getCrewList, updateFlight, } from './flightService.js';
import { closeAnnouncementLink, postAnnouncementMessage, postReminderMessage, postThreadStaffPing, sendUrgentHostDm, upsertHostDashboardDm, } from './discordSyncService.js';
export function evaluateFlightMilestones(flight, nowUnix) {
    if (flight.status === FlightStatus.CANCELLED ||
        flight.status === FlightStatus.COMPLETED ||
        flight.status === FlightStatus.LINK_CLOSED) {
        return [];
    }
    const actions = [];
    // T - 2 Hours
    if (!flight.reminderSent && nowUnix >= flight.departureUnix - 7200) {
        actions.push('SEND_REMINDER');
    }
    // T - 30 Minutes
    if (!flight.staffPingSent && nowUnix >= flight.departureUnix - 1800) {
        actions.push('SEND_STAFF_PING');
    }
    // T - 0 Check-In Open
    if (!flight.announcementSent && nowUnix >= flight.departureUnix) {
        if (flight.privateServerLink) {
            actions.push('OPEN_CHECKIN');
        }
        else if (!flight.missingLinkNotified) {
            actions.push('NOTIFY_MISSING_LINK');
        }
    }
    // T + 10 Minutes Link Closure
    if (flight.status === FlightStatus.CHECKIN_OPEN &&
        !flight.linkClosedSent &&
        flight.linkCloseUnix !== null &&
        nowUnix >= flight.linkCloseUnix) {
        actions.push('CLOSE_LINK');
    }
    return actions;
}
export function computeDelayResetFlags(newDepartureUnix, nowUnix, currentFlags = {
    reminderSent: false,
    staffPingSent: false,
}) {
    return {
        reminderSent: newDepartureUnix - 7200 > nowUnix ? false : currentFlags.reminderSent,
        staffPingSent: newDepartureUnix - 1800 > nowUnix ? false : currentFlags.staffPingSent,
        announcementSent: false,
        linkClosedSent: false,
        missingLinkNotified: false,
        linkCloseUnix: null,
    };
}
export async function processFlightMilestones(client, db, config, flight, nowUnix = Math.floor(Date.now() / 1000)) {
    const actions = evaluateFlightMilestones(flight, nowUnix);
    if (actions.length === 0)
        return;
    let current = flight;
    for (const action of actions) {
        try {
            if (action === 'SEND_REMINDER') {
                const reminderMsgId = await postReminderMessage(client, config, current);
                const updated = await updateFlight(db, current.flightId, {
                    reminderSent: true,
                    reminderMsgId,
                });
                if (updated)
                    current = updated;
                logger.info('Scheduler', `Sent T-2h reminder for VS${current.flightNumber}`);
            }
            else if (action === 'SEND_STAFF_PING') {
                const crew = await getCrewList(db, current.flightId);
                await postThreadStaffPing(client, current, crew);
                if (!current.privateServerLink) {
                    await sendUrgentHostDm(client, current.hostId, `⚠️ **Urgent:** Flight **VS${current.flightNumber}** is 30 minutes from departure and your Private Server Link is still not set! Use **Set Server Link** on your Host DM Dashboard right away.`);
                }
                const updated = await updateFlight(db, current.flightId, {
                    staffPingSent: true,
                });
                if (updated)
                    current = updated;
                logger.info('Scheduler', `Sent T-30m staff ping for VS${current.flightNumber}`);
            }
            else if (action === 'NOTIFY_MISSING_LINK') {
                await sendUrgentHostDm(client, current.hostId, `🚨 **Check-In Blocked:** Flight **VS${current.flightNumber}** reached T-0 departure time, but **Private Server Link** is still missing! Set it on your Host DM Dashboard immediately to publish the passenger check-in announcement.`);
                const updated = await updateFlight(db, current.flightId, {
                    missingLinkNotified: true,
                });
                if (updated)
                    current = updated;
                logger.warn('Scheduler', `Held T-0 announcement for VS${current.flightNumber} (missing server link)`);
            }
            else if (action === 'OPEN_CHECKIN') {
                const linkCloseUnix = current.departureUnix + 600;
                const flightForPost = {
                    ...current,
                    linkCloseUnix,
                    status: FlightStatus.CHECKIN_OPEN,
                };
                const announcementMsgId = await postAnnouncementMessage(client, config, flightForPost);
                const updated = await updateFlight(db, current.flightId, {
                    announcementSent: true,
                    announcementMsgId,
                    linkCloseUnix,
                    status: FlightStatus.CHECKIN_OPEN,
                });
                if (updated)
                    current = updated;
                const [crew, bookings] = await Promise.all([
                    getCrewList(db, current.flightId),
                    getBookingsList(db, current.flightId),
                ]);
                const newDmId = await upsertHostDashboardDm(client, current, crew, bookings.length);
                if (newDmId && newDmId !== current.hostDmMsgId) {
                    await updateFlight(db, current.flightId, { hostDmMsgId: newDmId });
                }
                logger.info('Scheduler', `Opened T-0 check-in for VS${current.flightNumber}`);
            }
            else if (action === 'CLOSE_LINK') {
                await closeAnnouncementLink(client, config, current);
                const updated = await updateFlight(db, current.flightId, {
                    linkClosedSent: true,
                    status: FlightStatus.LINK_CLOSED,
                });
                if (updated)
                    current = updated;
                const [crew, bookings] = await Promise.all([
                    getCrewList(db, current.flightId),
                    getBookingsList(db, current.flightId),
                ]);
                const newDmId = await upsertHostDashboardDm(client, current, crew, bookings.length);
                if (newDmId && newDmId !== current.hostDmMsgId) {
                    await updateFlight(db, current.flightId, { hostDmMsgId: newDmId });
                }
                logger.info('Scheduler', `Closed T+10m server link for VS${current.flightNumber}`);
            }
        }
        catch (err) {
            logger.error('Scheduler', `Error processing ${action} for ${current.flightId}`, err);
        }
    }
}
export function startScheduler(client, db, config, intervalMs = 30_000) {
    let isPolling = false;
    const runTick = async () => {
        if (isPolling)
            return;
        isPolling = true;
        try {
            const activeFlights = await getActiveFlights(db);
            const nowUnix = Math.floor(Date.now() / 1000);
            for (const flight of activeFlights) {
                await processFlightMilestones(client, db, config, flight, nowUnix);
            }
        }
        catch (err) {
            logger.error('Scheduler', 'Polling tick failed', err);
        }
        finally {
            isPolling = false;
        }
    };
    void runTick();
    const timer = setInterval(() => {
        void runTick();
    }, intervalMs);
    logger.info('Scheduler', `Started persistent Firestore poller (interval: ${intervalMs}ms)`);
    return {
        stop: () => {
            clearInterval(timer);
            logger.info('Scheduler', 'Stopped Firestore poller');
        },
    };
}
