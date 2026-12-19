import { FlightStatus } from '../types/flight.js';
import { logger } from '../utils/logger.js';
import { getActiveFlights, getBookingsList, getCrewList, getPendingCancelNoticeFlights, updateFlight, } from './flightService.js';
import { closeAnnouncementLink, postAnnouncementMessage, postReminderMessage, postThreadStaffPing, safeDeleteMessage, sendUrgentHostDm, syncFlightBoard, upsertHostDashboardDm, } from './discordSyncService.js';
import { expireCareerApplicationAtomic, getInProgressCareerApplications, } from './careerService.js';
import { editComponentsV2DmMessage, sendComponentsV2Dm } from './careerSyncService.js';
import { buildCareerMarkdownAttachment, recordAuditLog, } from './auditService.js';
import { buildExpiredDmPayload, buildQuestionDmPayload } from '../templates/careerComponents.js';
import { getDepartment } from '../config/careerQuestions.js';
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
export function recalculateTimeAndFlags(flight, newDepartureUnix, nowUnix, mode) {
    const tMinus2h = newDepartureUnix - 7200;
    const tMinus30m = newDepartureUnix - 1800;
    if (newDepartureUnix > nowUnix) {
        const resetReminder = tMinus2h > nowUnix;
        const resetStaffPing = tMinus30m > nowUnix;
        let nextStatus = flight.status;
        if (mode === 'DELAY') {
            nextStatus = FlightStatus.DELAYED;
        }
        else if (mode === 'RESCHEDULE') {
            nextStatus = FlightStatus.RESCHEDULED;
        }
        else if (flight.status === FlightStatus.CHECKIN_OPEN ||
            flight.status === FlightStatus.LINK_CLOSED) {
            nextStatus = FlightStatus.RESCHEDULED;
        }
        return {
            patch: {
                departureUnix: newDepartureUnix,
                status: nextStatus,
                reminderSent: resetReminder ? false : flight.reminderSent,
                reminderMsgId: resetReminder ? null : flight.reminderMsgId,
                staffPingSent: resetStaffPing ? false : flight.staffPingSent,
                announcementSent: false,
                announcementMsgId: null,
                linkClosedSent: false,
                missingLinkNotified: false,
                linkCloseUnix: null,
            },
            deleteReminderMsgId: resetReminder ? flight.reminderMsgId : null,
            deleteAnnouncementMsgId: flight.announcementMsgId,
        };
    }
    // If departureUnix is <= nowUnix while already in CHECKIN_OPEN, recalculate linkCloseUnix mathematically
    const nextLinkCloseUnix = flight.status === FlightStatus.CHECKIN_OPEN
        ? Math.max(nowUnix + 60, newDepartureUnix + 600)
        : flight.linkCloseUnix;
    return {
        patch: {
            departureUnix: newDepartureUnix,
            linkCloseUnix: nextLinkCloseUnix,
        },
        deleteReminderMsgId: null,
        deleteAnnouncementMsgId: null,
    };
}
export function calculateLinkCloseExtension(flight, extendSeconds, nowUnix) {
    const base = Math.max(nowUnix, flight.linkCloseUnix ?? nowUnix);
    return base + extendSeconds;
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
                void recordAuditLog(client, db, config, {
                    category: 'FLIGHT',
                    action: 'FLIGHT_MILESTONE_REMINDER',
                    guildId: config.discord.guildId,
                    actorId: 'SYSTEM',
                    flightId: current.flightId,
                    summary: `Sent T-2h reminder for VS${current.flightNumber}`,
                    details: {
                        flightNumber: `VS${current.flightNumber}`,
                        departureUnix: current.departureUnix,
                    },
                });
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
                void recordAuditLog(client, db, config, {
                    category: 'FLIGHT',
                    action: 'FLIGHT_MILESTONE_CREW_ALERT',
                    guildId: config.discord.guildId,
                    actorId: 'SYSTEM',
                    flightId: current.flightId,
                    summary: `Sent T-30m staff briefing alert for VS${current.flightNumber}`,
                    details: {
                        flightNumber: `VS${current.flightNumber}`,
                        crewCount: crew.length,
                        hasServerLink: Boolean(current.privateServerLink),
                    },
                });
                logger.info('Scheduler', `Sent T-30m staff ping for VS${current.flightNumber}`);
            }
            else if (action === 'NOTIFY_MISSING_LINK') {
                await sendUrgentHostDm(client, current.hostId, `🚨 **Check-In Blocked:** Flight **VS${current.flightNumber}** reached T-0 departure time, but **Private Server Link** is still missing! Set it on your Host DM Dashboard immediately to publish the passenger check-in announcement.`);
                const updated = await updateFlight(db, current.flightId, {
                    missingLinkNotified: true,
                });
                if (updated)
                    current = updated;
                void recordAuditLog(client, db, config, {
                    category: 'FLIGHT',
                    action: 'FLIGHT_MILESTONE_MISSING_LINK',
                    guildId: config.discord.guildId,
                    actorId: 'SYSTEM',
                    targetUserId: current.hostId,
                    flightId: current.flightId,
                    summary: `Held T-0 check-in for VS${current.flightNumber} (missing Private Server Link)`,
                    details: {
                        flightNumber: `VS${current.flightNumber}`,
                    },
                });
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
                const newDmId = await upsertHostDashboardDm(client, current, crew, bookings);
                if (newDmId && newDmId !== current.hostDmMsgId) {
                    await updateFlight(db, current.flightId, { hostDmMsgId: newDmId });
                }
                void recordAuditLog(client, db, config, {
                    category: 'FLIGHT',
                    action: 'FLIGHT_MILESTONE_CHECKIN_OPEN',
                    guildId: config.discord.guildId,
                    actorId: 'SYSTEM',
                    flightId: current.flightId,
                    summary: `Opened T-0 check-in for VS${current.flightNumber}`,
                    details: {
                        flightNumber: `VS${current.flightNumber}`,
                        linkCloseUnix,
                        bookings: bookings.length,
                    },
                });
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
                await syncFlightBoard(client, config, current, bookings.length, true);
                const newDmId = await upsertHostDashboardDm(client, current, crew, bookings);
                if (newDmId && newDmId !== current.hostDmMsgId) {
                    await updateFlight(db, current.flightId, { hostDmMsgId: newDmId });
                }
                void recordAuditLog(client, db, config, {
                    category: 'FLIGHT',
                    action: 'FLIGHT_MILESTONE_LINK_CLOSED',
                    guildId: config.discord.guildId,
                    actorId: 'SYSTEM',
                    flightId: current.flightId,
                    summary: `Closed T+10m server link and locked bookings for VS${current.flightNumber}`,
                    details: {
                        flightNumber: `VS${current.flightNumber}`,
                        bookings: bookings.length,
                    },
                });
                logger.info('Scheduler', `Closed T+10m server link & locked bookings for VS${current.flightNumber}`);
            }
        }
        catch (err) {
            logger.error('Scheduler', `Error processing ${action} for ${current.flightId}`, err);
        }
    }
}
export function shouldDeleteCancelNotice(flight, nowUnix) {
    return (flight.status === FlightStatus.CANCELLED &&
        Boolean(flight.cancelNoticeMsgId) &&
        !flight.cancelNoticeDeleted &&
        typeof flight.cancelNoticeDeleteAtUnix === 'number' &&
        nowUnix >= flight.cancelNoticeDeleteAtUnix);
}
export async function processExpiredCancelNotices(client, db, config, nowUnix = Math.floor(Date.now() / 1000)) {
    const pending = await getPendingCancelNoticeFlights(db);
    for (const flight of pending) {
        if (!shouldDeleteCancelNotice(flight, nowUnix) || !flight.cancelNoticeMsgId) {
            continue;
        }
        try {
            await safeDeleteMessage(client, config.channels.updatesId, flight.cancelNoticeMsgId);
            await updateFlight(db, flight.flightId, { cancelNoticeDeleted: true });
            void recordAuditLog(client, db, config, {
                category: 'FLIGHT',
                action: 'FLIGHT_CANCEL_NOTICE_DELETED',
                guildId: config.discord.guildId,
                actorId: 'SYSTEM',
                flightId: flight.flightId,
                summary: `Auto-deleted 24h cancellation notice for VS${flight.flightNumber}`,
                details: {
                    flightNumber: `VS${flight.flightNumber}`,
                },
            });
            logger.info('Scheduler', `Auto-deleted 24h cancellation notice for VS${flight.flightNumber}`);
        }
        catch (err) {
            logger.error('Scheduler', `Error deleting cancel notice for ${flight.flightId}`, err);
        }
    }
}
export function shouldExpireCareerApp(app, nowUnix) {
    return app.status === 'IN_PROGRESS' && nowUnix > app.questionExpiresAt;
}
export async function processExpiredCareerApplications(client, db, config, nowUnix = Math.floor(Date.now() / 1000)) {
    const activeApps = await getInProgressCareerApplications(db);
    for (const app of activeApps) {
        if (!shouldExpireCareerApp(app, nowUnix)) {
            continue;
        }
        try {
            const res = await expireCareerApplicationAtomic(db, app.appId, nowUnix);
            if (res.expired && res.app) {
                const questions = getDepartment(res.app.departmentKey).questions;
                const qText = questions[res.app.currentQuestionIndex] ?? '';
                await editComponentsV2DmMessage(client, res.app.userId, res.app.lastQuestionMsgId, buildQuestionDmPayload(res.app, qText, questions.length, true));
                await sendComponentsV2Dm(client, res.app.userId, buildExpiredDmPayload(res.app));
                void recordAuditLog(client, db, config, {
                    category: 'CAREER',
                    action: 'CAREER_EXPIRED',
                    guildId: res.app.guildId,
                    actorId: 'SYSTEM',
                    targetUserId: res.app.userId,
                    appId: res.app.appId,
                    summary: `${res.app.departmentName} application expired after 10m timer on Q${res.app.currentQuestionIndex + 1}`,
                    details: {
                        departmentKey: res.app.departmentKey,
                        departmentName: res.app.departmentName,
                        answeredCount: res.app.answers.length,
                    },
                    markdownFile: buildCareerMarkdownAttachment(res.app),
                });
                logger.info('Scheduler', `Expired career application ${res.app.appId} (${res.app.departmentKey}) for user ${res.app.userId}`);
            }
        }
        catch (err) {
            logger.error('Scheduler', `Error expiring career app ${app.appId}`, err);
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
            await processExpiredCancelNotices(client, db, config, nowUnix);
            await processExpiredCareerApplications(client, db, config, nowUnix);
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
