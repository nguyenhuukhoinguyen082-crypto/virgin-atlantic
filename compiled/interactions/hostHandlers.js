import { ActionRowBuilder, MessageFlags, ModalBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle, } from 'discord.js';
import { CabinClass, CrewRoleType, FlightStatus, } from '../types/flight.js';
import { buildCustomId } from '../utils/customId.js';
import { formatCabinClassName, isValidHttpUrl, normalizeFlightNumber, normalizeIata, parseFlexibleTimeInput, validateDepartureUnix, } from '../templates/messages.js';
import { resolveCabinClassPreset } from '../utils/permissions.js';
import { renderBoardingPass } from '../canvas/boardingPass.js';
import { adminAssignCrewAtomic, adminUpdateBookingClassAtomic, deleteBookingAtomic, getBookingsList, getCrewList, getFlight, removeCrewAtomic, updateFlight, } from '../services/flightService.js';
import { buildBookingCancelComponents, buildBookingDmEmbed, cleanupCompletedFlightArtifacts, closeAnnouncementLink, createBoardingPassAttachment, disableOldHostDashboardDm, notifyPromotedCrewMember, postAnnouncementMessage, postFlightLog, postFlightUpdate, postServerLinkUpdateInThread, syncAnnouncementMessage, syncBriefingMessage, syncEverySurfaceForFlight, upsertHostDashboardDm, } from '../services/discordSyncService.js';
import { calculateLinkCloseExtension, recalculateTimeAndFlags, } from '../services/schedulerService.js';
import { recordAuditLog } from '../services/auditService.js';
function makeInput(id, label, style, required, currentValue, maxLength = 200) {
    const input = new TextInputBuilder()
        .setCustomId(id)
        .setLabel(label)
        .setStyle(style)
        .setRequired(required)
        .setMaxLength(maxLength);
    if (currentValue && currentValue.length > 0) {
        input.setValue(currentValue.slice(0, maxLength));
    }
    return new ActionRowBuilder().addComponents(input);
}
function parseDiscordUserId(raw) {
    const digits = raw.trim().replace(/[<@!>]/g, '');
    return /^\d{15,22}$/.test(digits) ? digits : null;
}
function parseCabinClassInput(raw) {
    const clean = raw.trim().toUpperCase();
    if (clean === 'UPPER' || clean === 'UPPER CLASS' || clean === 'FIRST') {
        return CabinClass.UPPER;
    }
    if (clean === 'PREMIUM' || clean === 'BUSINESS') {
        return CabinClass.PREMIUM;
    }
    if (clean === 'ECONOMY' || clean === 'ECON') {
        return CabinClass.ECONOMY;
    }
    return null;
}
function roleLabel(role) {
    switch (role) {
        case CrewRoleType.FLIGHT_DECK:
            return 'Flight Deck';
        case CrewRoleType.CABIN_CREW:
            return 'Cabin Crew';
        case CrewRoleType.GROUND_CREW:
            return 'Ground Crew';
        case CrewRoleType.BACKUP:
            return 'Backup Staff';
    }
}
async function syncAllFlightSurfaces(client, db, config, flight, options = {}) {
    const [crew, bookings] = await Promise.all([
        getCrewList(db, flight.flightId),
        getBookingsList(db, flight.flightId),
    ]);
    const newDmId = await syncEverySurfaceForFlight(client, config, flight, crew, bookings, options);
    if (newDmId && newDmId !== flight.hostDmMsgId) {
        return (await updateFlight(db, flight.flightId, { hostDmMsgId: newDmId })) ?? flight;
    }
    return flight;
}
export async function handleHostButton(interaction, action, flightId, client, db, config) {
    const flight = await getFlight(db, flightId);
    if (!flight) {
        await interaction.reply({ content: '❌ Flight not found.', flags: MessageFlags.Ephemeral });
        return;
    }
    if (interaction.user.id !== flight.hostId) {
        await interaction.reply({
            content: '❌ Only the assigned flight host can use this dashboard.',
            flags: MessageFlags.Ephemeral,
        });
        return;
    }
    if (flight.status === FlightStatus.CANCELLED || flight.status === FlightStatus.COMPLETED) {
        await interaction.reply({
            content: `❌ This flight is already **${flight.status}**.`,
            flags: MessageFlags.Ephemeral,
        });
        return;
    }
    if (action === 'rf') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        await syncAllFlightSurfaces(client, db, config, flight);
        await interaction.editReply({
            content: `✅ Force-synced **VS${flight.flightNumber}** across Event, Briefing, Thread, Flight Board, Announcements, Reminders, and Host Dashboard!`,
        });
        return;
    }
    if (action === 'ed') {
        const select = new StringSelectMenuBuilder()
            .setCustomId(buildCustomId('host', 'es', flightId))
            .setPlaceholder('Choose which section to edit...')
            .addOptions({ label: 'Core Flight Info', description: 'Flight #, Callsign, Aircraft, Island, Terminal', value: 'core' }, { label: 'Departure Airport', description: 'Departure IATA, Airport Name, City, Country', value: 'dep' }, { label: 'Arrival Airport', description: 'Arrival IATA, Airport Name, City, Country', value: 'arr' }, { label: 'Operations, Time & Remarks', description: 'Route, Classes, Amenities, Remarks, Departure Time (+math)', value: 'ops' }, { label: 'Transfer Host Ownership', description: 'Hand over Host DM Dashboard to another user ID', value: 'host' });
        await interaction.reply({
            content: `Select which section of **VS${flight.flightNumber}** you want to edit (all Discord surfaces sync automatically):`,
            components: [new ActionRowBuilder().addComponents(select)],
            flags: MessageFlags.Ephemeral,
        });
        return;
    }
    if (action === 'qt') {
        const select = new StringSelectMenuBuilder()
            .setCustomId(buildCustomId('host', 'qs', flightId))
            .setPlaceholder('Choose a quick time or check-in action...')
            .addOptions({ label: 'Shift Departure +15 Minutes', description: 'Recalculates timeline & posts Delayed update', value: 'delay_15m' }, { label: 'Shift Departure +30 Minutes', description: 'Recalculates timeline & posts Delayed update', value: 'delay_30m' }, { label: 'Shift Departure +1 Hour', description: 'Recalculates timeline & posts Delayed update', value: 'delay_60m' }, { label: 'Extend Link Close +5 Minutes', description: 'Adds 5m to Check-In link close countdown', value: 'ext_5m' }, { label: 'Extend Link Close +10 Minutes', description: 'Adds 10m to Check-In link close countdown', value: 'ext_10m' }, { label: 'Open Check-In Now', description: 'Immediately posts check-in announcement (requires link)', value: 'open_now' }, { label: 'Close Check-In Link Now', description: 'Immediately closes server link & locks bookings', value: 'close_now' });
        await interaction.reply({
            content: `Quick Time & Check-In Controls for **VS${flight.flightNumber}**:`,
            components: [new ActionRowBuilder().addComponents(select)],
            flags: MessageFlags.Ephemeral,
        });
        return;
    }
    if (action === 'mc') {
        const crew = await getCrewList(db, flightId);
        const lines = crew.length > 0
            ? crew.map((c) => `• <@${c.userId}> — **${roleLabel(c.roleType)}**${c.intendedRole ? ` (from ${roleLabel(c.intendedRole)})` : ''}`)
            : ['• No crew claimed yet.'];
        const select = new StringSelectMenuBuilder()
            .setCustomId(buildCustomId('host', 'ms', flightId))
            .setPlaceholder('Choose a crew management action...')
            .addOptions({ label: 'Assign Flight Deck', description: 'Add a user to Flight Deck (max 2)', value: 'assign_fd' }, { label: 'Assign Cabin Crew', description: 'Add a user to Cabin Crew (max 2)', value: 'assign_cc' }, { label: 'Assign Ground Crew', description: 'Add a user to Ground Crew (max 2)', value: 'assign_gc' }, { label: 'Assign Backup Staff', description: 'Add a user to Backup Staff', value: 'assign_bk' }, { label: 'Remove Crew Member', description: 'Remove a user (auto-promotes matching Backup)', value: 'remove_crew' });
        await interaction.reply({
            content: `**Crew Roster — VS${flight.flightNumber}**\n${lines.join('\n')}`,
            components: [new ActionRowBuilder().addComponents(select)],
            flags: MessageFlags.Ephemeral,
        });
        return;
    }
    if (action === 'mp') {
        const bookings = await getBookingsList(db, flightId);
        const preview = bookings.slice(0, 20).map((b) => `• \`${b.bookingRef}\` | Seat \`${b.seatCode}\` | **${formatCabinClassName(b.cabinClass)}** | <@${b.userId}> (${b.username})`);
        if (bookings.length > 20) {
            preview.push(`...and ${bookings.length - 20} more passenger(s).`);
        }
        const select = new StringSelectMenuBuilder()
            .setCustomId(buildCustomId('host', 'ps', flightId))
            .setPlaceholder('Choose a passenger management action...')
            .addOptions({ label: 'Change Passenger Cabin Class', description: 'Upgrade/downgrade a passenger & re-issue boarding pass', value: 'upgrade_pax' }, { label: 'Cancel / Remove Passenger Booking', description: 'Remove a passenger by User ID or Booking Ref', value: 'remove_pax' }, { label: 'Re-Send Boarding Pass DM', description: 'Re-generate & DM boarding pass by User ID or Booking Ref', value: 'resend_pass' });
        await interaction.reply({
            content: `**Passenger Manifest — VS${flight.flightNumber} (${bookings.length} Booked)**\n${preview.length > 0 ? preview.join('\n') : '• No passengers booked yet.'}`,
            components: [new ActionRowBuilder().addComponents(select)],
            flags: MessageFlags.Ephemeral,
        });
        return;
    }
    if (action === 'lk') {
        const modal = new ModalBuilder()
            .setCustomId(buildCustomId('host', 'lm', flightId))
            .setTitle(`Set Private Server Link — VS${flight.flightNumber}`)
            .addComponents(makeInput('private_server_link', 'Private Server URL (https://...)', TextInputStyle.Short, true, flight.privateServerLink, 500));
        await interaction.showModal(modal);
        return;
    }
    if (action === 'dl') {
        const modal = new ModalBuilder()
            .setCustomId(buildCustomId('host', 'dm', flightId))
            .setTitle(`Delay / Reschedule — VS${flight.flightNumber}`)
            .addComponents(makeInput('action_type', 'Type: Delayed or Rescheduled', TextInputStyle.Short, true, 'Delayed', 20), makeInput('new_departure_unix', 'New Unix Timestamp OR +30m / +2h offset', TextInputStyle.Short, true, String(flight.departureUnix), 30), makeInput('reason', 'Reason for delay or reschedule', TextInputStyle.Paragraph, true, undefined, 400));
        await interaction.showModal(modal);
        return;
    }
    if (action === 'cn') {
        const modal = new ModalBuilder()
            .setCustomId(buildCustomId('host', 'cm', flightId))
            .setTitle(`Cancel Flight — VS${flight.flightNumber}`)
            .addComponents(makeInput('reason', 'Reason for cancellation', TextInputStyle.Paragraph, true, undefined, 400));
        await interaction.showModal(modal);
        return;
    }
    if (action === 'cp') {
        const bookings = await getBookingsList(db, flightId);
        const modal = new ModalBuilder()
            .setCustomId(buildCustomId('host', 'pm', flightId))
            .setTitle(`Complete Flight — VS${flight.flightNumber}`)
            .addComponents(makeInput('total_pax', 'Total Pax', TextInputStyle.Short, true, String(bookings.length), 10), makeInput('flight_rating', 'Flight Rating (e.g., 10/10)', TextInputStyle.Short, true, '10/10', 30), makeInput('remarks', 'Final Remarks (optional)', TextInputStyle.Paragraph, false, flight.remarks, 400));
        await interaction.showModal(modal);
        return;
    }
    await interaction.reply({ content: '❌ Unknown host dashboard action.', flags: MessageFlags.Ephemeral });
}
export async function handleHostSelectMenu(interaction, action, flightId, client, db, config) {
    const flight = await getFlight(db, flightId);
    if (!flight) {
        await interaction.reply({ content: '❌ Flight not found.', flags: MessageFlags.Ephemeral });
        return;
    }
    if (interaction.user.id !== flight.hostId) {
        await interaction.reply({ content: '❌ Host authorization failed.', flags: MessageFlags.Ephemeral });
        return;
    }
    if (flight.status === FlightStatus.CANCELLED || flight.status === FlightStatus.COMPLETED) {
        await interaction.reply({ content: `❌ Flight is already **${flight.status}**.`, flags: MessageFlags.Ephemeral });
        return;
    }
    const choice = interaction.values[0];
    // Edit Details Category Select
    if (action === 'es') {
        if (choice === 'core') {
            const modal = new ModalBuilder()
                .setCustomId(buildCustomId('host', 'em', flightId, 'core'))
                .setTitle(`Edit Core Info — VS${flight.flightNumber}`)
                .addComponents(makeInput('flight_number', 'Flight Number', TextInputStyle.Short, true, flight.flightNumber, 20), makeInput('callsign', 'Callsign', TextInputStyle.Short, true, flight.callsign, 30), makeInput('aircraft', 'Aircraft', TextInputStyle.Short, true, flight.aircraft, 100), makeInput('island_name', 'Island Name', TextInputStyle.Short, true, flight.islandName, 100), makeInput('terminal', 'Terminal', TextInputStyle.Short, true, flight.terminal, 40));
            await interaction.showModal(modal);
            return;
        }
        if (choice === 'dep') {
            const modal = new ModalBuilder()
                .setCustomId(buildCustomId('host', 'em', flightId, 'dep'))
                .setTitle(`Edit Departure — VS${flight.flightNumber}`)
                .addComponents(makeInput('dep_iata', 'Departure IATA', TextInputStyle.Short, true, flight.depIata, 4), makeInput('dep_airport', 'Departure Airport', TextInputStyle.Short, true, flight.depAirport, 120), makeInput('dep_city', 'Departure City', TextInputStyle.Short, true, flight.depCity, 80), makeInput('dep_country', 'Departure Country', TextInputStyle.Short, true, flight.depCountry, 80));
            await interaction.showModal(modal);
            return;
        }
        if (choice === 'arr') {
            const modal = new ModalBuilder()
                .setCustomId(buildCustomId('host', 'em', flightId, 'arr'))
                .setTitle(`Edit Arrival — VS${flight.flightNumber}`)
                .addComponents(makeInput('arr_iata', 'Arrival IATA', TextInputStyle.Short, true, flight.arrIata, 4), makeInput('arr_airport', 'Arrival Airport', TextInputStyle.Short, true, flight.arrAirport, 120), makeInput('arr_city', 'Arrival City', TextInputStyle.Short, true, flight.arrCity, 80), makeInput('arr_country', 'Arrival Country', TextInputStyle.Short, true, flight.arrCountry, 80));
            await interaction.showModal(modal);
            return;
        }
        if (choice === 'ops') {
            const modal = new ModalBuilder()
                .setCustomId(buildCustomId('host', 'em', flightId, 'ops'))
                .setTitle(`Edit Operations — VS${flight.flightNumber}`)
                .addComponents(makeInput('in_game_route', 'In-Game Route', TextInputStyle.Short, true, flight.inGameRoute, 120), makeInput('cabin_class', 'Cabin Class (ALL / UPPER_PREMIUM / UPPER / PREMIUM / ECONOMY)', TextInputStyle.Short, true, flight.cabinClassLabel, 100), makeInput('in_flight_amenities', 'In-Flight Amenities', TextInputStyle.Short, true, flight.inFlightAmenities, 200), makeInput('remarks', 'Remarks', TextInputStyle.Short, false, flight.remarks, 200), makeInput('departure_unix', 'Departure Unix Seconds OR +15m / +1h offset', TextInputStyle.Short, true, String(flight.departureUnix), 30));
            await interaction.showModal(modal);
            return;
        }
        if (choice === 'host') {
            const modal = new ModalBuilder()
                .setCustomId(buildCustomId('host', 'em', flightId, 'host'))
                .setTitle(`Transfer Host — VS${flight.flightNumber}`)
                .addComponents(makeInput('new_host_id', 'New Host Discord User ID (or @mention)', TextInputStyle.Short, true, flight.hostId, 40));
            await interaction.showModal(modal);
            return;
        }
    }
    // Quick Time / Check-In Controls
    if (action === 'qs') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const nowUnix = Math.floor(Date.now() / 1000);
        if (choice === 'delay_15m' || choice === 'delay_30m' || choice === 'delay_60m') {
            const delta = choice === 'delay_15m' ? 900 : choice === 'delay_30m' ? 1800 : 3600;
            const newUnix = Math.max(nowUnix + 60, flight.departureUnix + delta);
            const calc = recalculateTimeAndFlags(flight, newUnix, nowUnix, 'DELAY');
            const updated = await updateFlight(db, flightId, {
                ...calc.patch,
                statusReason: `Flight delayed by ${delta / 60} minutes`,
            });
            if (updated) {
                await syncAllFlightSurfaces(client, db, config, updated, {
                    deleteReminderMsgId: calc.deleteReminderMsgId,
                    deleteAnnouncementMsgId: calc.deleteAnnouncementMsgId,
                });
                await postFlightUpdate(client, config, updated, 'Delayed', `operational schedule adjustment (+${delta / 60}m)`, newUnix);
                void recordAuditLog(client, db, config, {
                    category: 'FLIGHT',
                    action: 'FLIGHT_DELAYED',
                    guildId: config.discord.guildId,
                    actorId: interaction.user.id,
                    flightId,
                    summary: `Quick-delayed VS${updated.flightNumber} by +${delta / 60}m`,
                    details: {
                        flightNumber: `VS${updated.flightNumber}`,
                        mode: 'DELAY',
                        newDepartureUnix: newUnix,
                        deltaMinutes: delta / 60,
                    },
                });
            }
            await interaction.editReply({
                content: `✅ Shifted departure by **+${delta / 60}m** to <t:${newUnix}:F>. Recalculated timeline, synced all Discord surfaces, and posted Flight Update.`,
            });
            return;
        }
        if (choice === 'ext_5m' || choice === 'ext_10m') {
            if (flight.status !== FlightStatus.CHECKIN_OPEN) {
                await interaction.editReply({
                    content: '❌ Link Close timer can only be extended while status is **CHECKIN_OPEN**.',
                });
                return;
            }
            const extendSecs = choice === 'ext_5m' ? 300 : 600;
            const nextClose = calculateLinkCloseExtension(flight, extendSecs, nowUnix);
            const updated = await updateFlight(db, flightId, {
                linkCloseUnix: nextClose,
                linkClosedSent: false,
            });
            if (updated) {
                await syncAllFlightSurfaces(client, db, config, updated);
                void recordAuditLog(client, db, config, {
                    category: 'FLIGHT',
                    action: 'FLIGHT_EDITED',
                    guildId: config.discord.guildId,
                    actorId: interaction.user.id,
                    flightId,
                    summary: `Extended link close time on VS${updated.flightNumber} by +${extendSecs / 60}m`,
                    details: {
                        flightNumber: `VS${updated.flightNumber}`,
                        nextCloseUnix: nextClose,
                    },
                });
            }
            await interaction.editReply({
                content: `✅ Extended Private Server Link close time by **+${extendSecs / 60}m** (now closes <t:${nextClose}:R>). Announcement & Dashboard updated.`,
            });
            return;
        }
        if (choice === 'open_now') {
            if (flight.announcementSent) {
                await interaction.editReply({ content: 'ℹ️ Check-in has already been opened.' });
                return;
            }
            if (!flight.privateServerLink) {
                await interaction.editReply({
                    content: '❌ Please set the **Private Server Link** first before opening check-in.',
                });
                return;
            }
            const linkCloseUnix = nowUnix + 600;
            const previewFlight = {
                ...flight,
                linkCloseUnix,
                status: FlightStatus.CHECKIN_OPEN,
            };
            const announcementMsgId = await postAnnouncementMessage(client, config, previewFlight);
            const updated = await updateFlight(db, flightId, {
                announcementSent: true,
                announcementMsgId,
                linkCloseUnix,
                status: FlightStatus.CHECKIN_OPEN,
            });
            if (updated) {
                await syncAllFlightSurfaces(client, db, config, updated);
                void recordAuditLog(client, db, config, {
                    category: 'FLIGHT',
                    action: 'FLIGHT_EDITED',
                    guildId: config.discord.guildId,
                    actorId: interaction.user.id,
                    flightId,
                    summary: `Manually opened check-in for VS${updated.flightNumber}`,
                    details: {
                        flightNumber: `VS${updated.flightNumber}`,
                        linkCloseUnix,
                    },
                });
            }
            await interaction.editReply({
                content: `✅ Check-in opened immediately! Announcement posted; link closes <t:${linkCloseUnix}:R>.`,
            });
            return;
        }
        if (choice === 'close_now') {
            if (flight.status !== FlightStatus.CHECKIN_OPEN) {
                await interaction.editReply({
                    content: '❌ Flight must be in **CHECKIN_OPEN** status to close the check-in link.',
                });
                return;
            }
            await closeAnnouncementLink(client, config, flight);
            const updated = await updateFlight(db, flightId, {
                linkClosedSent: true,
                status: FlightStatus.LINK_CLOSED,
            });
            if (updated) {
                await syncAllFlightSurfaces(client, db, config, updated);
                void recordAuditLog(client, db, config, {
                    category: 'FLIGHT',
                    action: 'FLIGHT_EDITED',
                    guildId: config.discord.guildId,
                    actorId: interaction.user.id,
                    flightId,
                    summary: `Manually closed check-in link for VS${updated.flightNumber}`,
                    details: {
                        flightNumber: `VS${updated.flightNumber}`,
                        status: FlightStatus.LINK_CLOSED,
                    },
                });
            }
            await interaction.editReply({
                content: '✅ Private Server Link closed immediately and Flight Board bookings locked.',
            });
            return;
        }
    }
    // Crew Management Select
    if (action === 'ms') {
        if (choice === 'remove_crew') {
            const modal = new ModalBuilder()
                .setCustomId(buildCustomId('host', 'cr', flightId))
                .setTitle(`Remove Crew — VS${flight.flightNumber}`)
                .addComponents(makeInput('user_id', 'Discord User ID (or @mention)', TextInputStyle.Short, true, undefined, 40));
            await interaction.showModal(modal);
            return;
        }
        const roleMap = {
            assign_fd: 'fd',
            assign_cc: 'cc',
            assign_gc: 'gc',
            assign_bk: 'bk',
        };
        const shortRole = roleMap[choice];
        if (shortRole) {
            const modal = new ModalBuilder()
                .setCustomId(buildCustomId('host', 'ca', flightId, shortRole))
                .setTitle(`Assign Crew — VS${flight.flightNumber}`)
                .addComponents(makeInput('user_id', 'Discord User ID (or @mention)', TextInputStyle.Short, true, undefined, 40));
            await interaction.showModal(modal);
            return;
        }
    }
    // Passenger Management Select
    if (action === 'ps') {
        if (choice === 'remove_pax') {
            const modal = new ModalBuilder()
                .setCustomId(buildCustomId('host', 'pr', flightId))
                .setTitle(`Remove Passenger — VS${flight.flightNumber}`)
                .addComponents(makeInput('target', 'Passenger User ID OR Booking Ref (e.g., VS9K2M)', TextInputStyle.Short, true, undefined, 40));
            await interaction.showModal(modal);
            return;
        }
        if (choice === 'upgrade_pax') {
            const modal = new ModalBuilder()
                .setCustomId(buildCustomId('host', 'pu', flightId))
                .setTitle(`Change Cabin Class — VS${flight.flightNumber}`)
                .addComponents(makeInput('target', 'Passenger User ID OR Booking Ref (e.g., VS9K2M)', TextInputStyle.Short, true, undefined, 40), makeInput('cabin_class', 'New Class: UPPER, PREMIUM, or ECONOMY', TextInputStyle.Short, true, 'UPPER', 20));
            await interaction.showModal(modal);
            return;
        }
        if (choice === 'resend_pass') {
            const modal = new ModalBuilder()
                .setCustomId(buildCustomId('host', 'pd', flightId))
                .setTitle(`Re-Send Boarding Pass — VS${flight.flightNumber}`)
                .addComponents(makeInput('target', 'Passenger User ID OR Booking Ref (e.g., VS9K2M)', TextInputStyle.Short, true, undefined, 40));
            await interaction.showModal(modal);
        }
    }
}
export async function handleHostModalSubmit(interaction, action, flightId, extra, client, db, config) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const flight = await getFlight(db, flightId);
    if (!flight) {
        await interaction.editReply({ content: '❌ Flight not found.' });
        return;
    }
    if (interaction.user.id !== flight.hostId) {
        await interaction.editReply({ content: '❌ Only the assigned flight host can submit changes.' });
        return;
    }
    if (flight.status === FlightStatus.CANCELLED || flight.status === FlightStatus.COMPLETED) {
        await interaction.editReply({
            content: `❌ Action aborted because this flight is already **${flight.status}**.`,
        });
        return;
    }
    // Edit Modals
    if (action === 'em') {
        if (extra === 'host') {
            const newHostId = parseDiscordUserId(interaction.fields.getTextInputValue('new_host_id'));
            if (!newHostId) {
                await interaction.editReply({ content: '❌ Please enter a valid Discord User ID.' });
                return;
            }
            const oldHostId = flight.hostId;
            const oldDmId = flight.hostDmMsgId;
            const updated = await updateFlight(db, flightId, {
                hostId: newHostId,
                hostDmMsgId: null,
            });
            if (updated) {
                await disableOldHostDashboardDm(client, oldHostId, oldDmId);
                await syncAllFlightSurfaces(client, db, config, updated);
                void recordAuditLog(client, db, config, {
                    category: 'FLIGHT',
                    action: 'FLIGHT_EDITED',
                    guildId: config.discord.guildId,
                    actorId: interaction.user.id,
                    targetUserId: newHostId,
                    flightId,
                    summary: `Transferred host ownership of VS${updated.flightNumber}`,
                    details: {
                        flightNumber: `VS${updated.flightNumber}`,
                        previousHostId: oldHostId,
                        newHostId,
                    },
                });
            }
            await interaction.editReply({
                content: `✅ Transferred flight host ownership to <@${newHostId}> and synced Dashboard + Scheduled Event.`,
            });
            return;
        }
        let patch = {};
        let deleteReminderMsgId = null;
        let deleteAnnouncementMsgId = null;
        if (extra === 'core') {
            patch = {
                flightNumber: normalizeFlightNumber(interaction.fields.getTextInputValue('flight_number')),
                callsign: interaction.fields.getTextInputValue('callsign').trim().toUpperCase(),
                aircraft: interaction.fields.getTextInputValue('aircraft').trim(),
                islandName: interaction.fields.getTextInputValue('island_name').trim(),
                terminal: interaction.fields.getTextInputValue('terminal').trim(),
            };
        }
        else if (extra === 'dep') {
            patch = {
                depIata: normalizeIata(interaction.fields.getTextInputValue('dep_iata')),
                depAirport: interaction.fields.getTextInputValue('dep_airport').trim(),
                depCity: interaction.fields.getTextInputValue('dep_city').trim(),
                depCountry: interaction.fields.getTextInputValue('dep_country').trim(),
            };
        }
        else if (extra === 'arr') {
            patch = {
                arrIata: normalizeIata(interaction.fields.getTextInputValue('arr_iata')),
                arrAirport: interaction.fields.getTextInputValue('arr_airport').trim(),
                arrCity: interaction.fields.getTextInputValue('arr_city').trim(),
                arrCountry: interaction.fields.getTextInputValue('arr_country').trim(),
            };
        }
        else if (extra === 'ops') {
            const timeRaw = interaction.fields.getTextInputValue('departure_unix');
            const parsedTime = parseFlexibleTimeInput(timeRaw, flight.departureUnix);
            if (parsedTime.unix === null) {
                await interaction.editReply({ content: `❌ ${parsedTime.error}` });
                return;
            }
            const nowUnix = Math.floor(Date.now() / 1000);
            const timeChanged = parsedTime.unix !== flight.departureUnix;
            if (timeChanged) {
                const check = validateDepartureUnix(parsedTime.unix, nowUnix, false);
                if (!check.valid) {
                    await interaction.editReply({ content: `❌ ${check.reason}` });
                    return;
                }
            }
            const cabinInput = interaction.fields.getTextInputValue('cabin_class').trim();
            const upperKey = cabinInput.toUpperCase();
            const preset = upperKey === 'ALL' ||
                upperKey === 'UPPER_PREMIUM' ||
                upperKey === 'UPPER' ||
                upperKey === 'PREMIUM' ||
                upperKey === 'ECONOMY'
                ? resolveCabinClassPreset(upperKey)
                : null;
            let timePatch = {};
            if (timeChanged) {
                const calc = recalculateTimeAndFlags(flight, parsedTime.unix, nowUnix, 'EDIT');
                timePatch = calc.patch;
                deleteReminderMsgId = calc.deleteReminderMsgId;
                deleteAnnouncementMsgId = calc.deleteAnnouncementMsgId;
            }
            patch = {
                inGameRoute: interaction.fields.getTextInputValue('in_game_route').trim(),
                cabinClassLabel: preset ? preset.label : cabinInput,
                ...(preset ? { allowedClasses: preset.allowedClasses } : {}),
                inFlightAmenities: interaction.fields.getTextInputValue('in_flight_amenities').trim(),
                remarks: interaction.fields.getTextInputValue('remarks')?.trim() || 'None',
                ...timePatch,
            };
        }
        const updated = await updateFlight(db, flightId, patch);
        if (updated) {
            await syncAllFlightSurfaces(client, db, config, updated, {
                deleteReminderMsgId,
                deleteAnnouncementMsgId,
            });
            void recordAuditLog(client, db, config, {
                category: 'FLIGHT',
                action: 'FLIGHT_EDITED',
                guildId: config.discord.guildId,
                actorId: interaction.user.id,
                flightId,
                summary: `Edited ${extra ?? 'details'} for VS${updated.flightNumber}`,
                details: {
                    flightNumber: `VS${updated.flightNumber}`,
                    section: extra ?? 'unknown',
                    departureUnix: updated.departureUnix,
                    route: `${updated.depIata} -> ${updated.arrIata}`,
                },
            });
        }
        await interaction.editReply({
            content: '✅ Flight details updated, timeline recalculated, and every Discord surface synced!',
        });
        return;
    }
    // Set Server Link Modal
    if (action === 'lm') {
        const link = interaction.fields.getTextInputValue('private_server_link').trim();
        if (!isValidHttpUrl(link)) {
            await interaction.editReply({ content: '❌ Please enter a valid `http://` or `https://` URL.' });
            return;
        }
        const updated = await updateFlight(db, flightId, {
            privateServerLink: link,
            missingLinkNotified: false,
        });
        if (updated) {
            if (updated.staffPingSent) {
                await postServerLinkUpdateInThread(client, updated);
            }
            if (updated.announcementSent && !updated.linkClosedSent) {
                await syncAnnouncementMessage(client, config, updated);
            }
            await syncAllFlightSurfaces(client, db, config, updated);
            void recordAuditLog(client, db, config, {
                category: 'FLIGHT',
                action: 'FLIGHT_EDITED',
                guildId: config.discord.guildId,
                actorId: interaction.user.id,
                flightId,
                summary: `Updated Private Server Link for VS${updated.flightNumber}`,
                details: {
                    flightNumber: `VS${updated.flightNumber}`,
                    section: 'private_server_link',
                },
            });
        }
        await interaction.editReply({ content: '✅ Private Server Link saved and synced across Discord!' });
        return;
    }
    // Crew Assign Modal
    if (action === 'ca') {
        const userId = parseDiscordUserId(interaction.fields.getTextInputValue('user_id'));
        if (!userId) {
            await interaction.editReply({ content: '❌ Enter a valid Discord User ID or @mention.' });
            return;
        }
        const roleMap = {
            fd: CrewRoleType.FLIGHT_DECK,
            cc: CrewRoleType.CABIN_CREW,
            gc: CrewRoleType.GROUND_CREW,
            bk: CrewRoleType.BACKUP,
        };
        const targetRole = extra ? roleMap[extra] : undefined;
        if (!targetRole) {
            await interaction.editReply({ content: '❌ Unknown crew role target.' });
            return;
        }
        const res = await adminAssignCrewAtomic(db, flightId, userId, targetRole);
        if (res.status === 'SLOT_FULL') {
            await interaction.editReply({
                content: `❌ **${roleLabel(targetRole)}** is already full (2/2). Remove someone first or assign to Backup Staff.`,
            });
            return;
        }
        const bookings = await getBookingsList(db, flightId);
        await syncBriefingMessage(client, config, flight, res.crew);
        const newDmId = await upsertHostDashboardDm(client, flight, res.crew, bookings);
        if (newDmId && newDmId !== flight.hostDmMsgId) {
            await updateFlight(db, flightId, { hostDmMsgId: newDmId });
        }
        void recordAuditLog(client, db, config, {
            category: 'CREW',
            action: 'CREW_CLAIMED',
            guildId: config.discord.guildId,
            actorId: interaction.user.id,
            targetUserId: userId,
            flightId,
            summary: `Host assigned crew member to ${roleLabel(targetRole)} on VS${flight.flightNumber}`,
            details: {
                flightNumber: `VS${flight.flightNumber}`,
                roleType: roleLabel(targetRole),
                assignedByHost: true,
            },
        });
        await interaction.editReply({
            content: `✅ Assigned <@${userId}> to **${roleLabel(targetRole)}** and synced Briefing + Dashboard.`,
        });
        return;
    }
    // Crew Remove Modal
    if (action === 'cr') {
        const userId = parseDiscordUserId(interaction.fields.getTextInputValue('user_id'));
        if (!userId) {
            await interaction.editReply({ content: '❌ Enter a valid Discord User ID or @mention.' });
            return;
        }
        const removal = await removeCrewAtomic(db, flightId, userId);
        if (!removal.removed) {
            await interaction.editReply({ content: `ℹ️ <@${userId}> is not currently on the crew roster.` });
            return;
        }
        const bookings = await getBookingsList(db, flightId);
        await syncBriefingMessage(client, config, flight, removal.crew);
        const newDmId = await upsertHostDashboardDm(client, flight, removal.crew, bookings);
        if (newDmId && newDmId !== flight.hostDmMsgId) {
            await updateFlight(db, flightId, { hostDmMsgId: newDmId });
        }
        if (removal.promotedUserId && removal.promotedRole) {
            await notifyPromotedCrewMember(client, flight, removal.promotedUserId, roleLabel(removal.promotedRole));
            void recordAuditLog(client, db, config, {
                category: 'CREW',
                action: 'CREW_AUTO_PROMOTED',
                guildId: config.discord.guildId,
                actorId: 'SYSTEM',
                targetUserId: removal.promotedUserId,
                flightId,
                summary: `Auto-promoted backup crew to ${roleLabel(removal.promotedRole)} on VS${flight.flightNumber}`,
                details: {
                    flightNumber: `VS${flight.flightNumber}`,
                    promotedRole: roleLabel(removal.promotedRole),
                    replacedUserId: userId,
                },
            });
        }
        void recordAuditLog(client, db, config, {
            category: 'CREW',
            action: 'CREW_HOST_REMOVED',
            guildId: config.discord.guildId,
            actorId: interaction.user.id,
            targetUserId: userId,
            flightId,
            summary: `Host removed crew member from ${roleLabel(removal.removedRole)} on VS${flight.flightNumber}`,
            details: {
                flightNumber: `VS${flight.flightNumber}`,
                roleType: roleLabel(removal.removedRole),
                promotedUserId: removal.promotedUserId ?? null,
            },
        });
        await interaction.editReply({
            content: `✅ Removed <@${userId}> from **${roleLabel(removal.removedRole)}**.${removal.promotedUserId ? ` Auto-promoted <@${removal.promotedUserId}>!` : ''}`,
        });
        return;
    }
    // Passenger Remove / Change Class / Re-send Boarding Pass
    if (action === 'pr' || action === 'pu' || action === 'pd') {
        const targetRaw = interaction.fields.getTextInputValue('target').trim();
        const bookings = await getBookingsList(db, flightId);
        const parsedId = parseDiscordUserId(targetRaw);
        const matched = bookings.find((b) => (parsedId && b.userId === parsedId) ||
            b.bookingRef.toUpperCase() === targetRaw.toUpperCase());
        if (!matched) {
            await interaction.editReply({
                content: `❌ No passenger booking found matching \`${targetRaw}\`.`,
            });
            return;
        }
        if (action === 'pr') {
            const del = await deleteBookingAtomic(db, flightId, matched.userId);
            if (del.outcome === 'CANCELLED') {
                await syncAllFlightSurfaces(client, db, config, flight);
                try {
                    const paxUser = await client.users.fetch(matched.userId);
                    await paxUser.send({
                        content: `ℹ️ Your booking (\`${matched.bookingRef}\`) on **VS${flight.flightNumber}** was removed by the Flight Host.`,
                    });
                }
                catch {
                    // Ignore DM disabled
                }
                void recordAuditLog(client, db, config, {
                    category: 'BOOKING',
                    action: 'BOOKING_HOST_REMOVED',
                    guildId: config.discord.guildId,
                    actorId: interaction.user.id,
                    targetUserId: matched.userId,
                    flightId,
                    summary: `Host removed passenger booking ${matched.bookingRef} on VS${flight.flightNumber}`,
                    details: {
                        flightNumber: `VS${flight.flightNumber}`,
                        bookingRef: matched.bookingRef,
                        cabinClass: formatCabinClassName(matched.cabinClass),
                        seatCode: matched.seatCode,
                    },
                });
            }
            await interaction.editReply({
                content: `✅ Removed booking \`${matched.bookingRef}\` (<@${matched.userId}>) and updated Flight Board + Dashboard.`,
            });
            return;
        }
        if (action === 'pu') {
            const nextClass = parseCabinClassInput(interaction.fields.getTextInputValue('cabin_class'));
            if (!nextClass) {
                await interaction.editReply({
                    content: '❌ Cabin class must be `UPPER`, `PREMIUM`, or `ECONOMY`.',
                });
                return;
            }
            const res = await adminUpdateBookingClassAtomic(db, flightId, matched.userId, nextClass);
            if (res.status !== 'UPDATED' || !res.booking) {
                await interaction.editReply({ content: '❌ Failed to update passenger cabin class.' });
                return;
            }
            await syncAllFlightSurfaces(client, db, config, flight);
            const pngBuffer = await renderBoardingPass(flight, res.booking);
            let dmSent = false;
            try {
                const paxUser = await client.users.fetch(matched.userId);
                await paxUser.send({
                    content: `🎫 Your cabin class on **VS${flight.flightNumber}** has been updated to **${formatCabinClassName(res.booking.cabinClass)}** (Seat \`${res.booking.seatCode}\`):`,
                    embeds: [buildBookingDmEmbed(flight, res.booking)],
                    files: [createBoardingPassAttachment(pngBuffer)],
                    components: buildBookingCancelComponents(flightId, false),
                });
                dmSent = true;
            }
            catch {
                dmSent = false;
            }
            void recordAuditLog(client, db, config, {
                category: 'FLIGHT',
                action: 'FLIGHT_EDITED',
                guildId: config.discord.guildId,
                actorId: interaction.user.id,
                targetUserId: matched.userId,
                flightId,
                summary: `Updated passenger ${matched.bookingRef} cabin class on VS${flight.flightNumber}`,
                details: {
                    flightNumber: `VS${flight.flightNumber}`,
                    bookingRef: res.booking.bookingRef,
                    newCabinClass: formatCabinClassName(res.booking.cabinClass),
                    newSeatCode: res.booking.seatCode,
                },
            });
            await interaction.editReply({
                content: `✅ Updated <@${matched.userId}> (\`${res.booking.bookingRef}\`) to **${formatCabinClassName(res.booking.cabinClass)}** Seat \`${res.booking.seatCode}\`.${dmSent ? ' Updated Boarding Pass sent via DM.' : ' (Passenger DMs closed.)'}`,
            });
            return;
        }
        if (action === 'pd') {
            const pngBuffer = await renderBoardingPass(flight, matched);
            try {
                const paxUser = await client.users.fetch(matched.userId);
                await paxUser.send({
                    content: `🎫 Re-issued Boarding Pass for **VS${flight.flightNumber}**:`,
                    embeds: [buildBookingDmEmbed(flight, matched)],
                    files: [createBoardingPassAttachment(pngBuffer)],
                    components: buildBookingCancelComponents(flightId, false),
                });
                await interaction.editReply({
                    content: `✅ Re-sent Boarding Pass (\`${matched.bookingRef}\`) to <@${matched.userId}> via DM.`,
                });
            }
            catch {
                await interaction.editReply({
                    content: `⚠️ Could not DM <@${matched.userId}> (DMs disabled). Here is their Boarding Pass (\`${matched.bookingRef}\`):`,
                    files: [createBoardingPassAttachment(pngBuffer)],
                });
            }
            return;
        }
    }
    // Delay / Reschedule Modal
    if (action === 'dm') {
        const rawType = interaction.fields.getTextInputValue('action_type').trim().toLowerCase();
        const actionType = rawType.includes('resched') ? 'Rescheduled' : 'Delayed';
        const mode = actionType === 'Rescheduled' ? 'RESCHEDULE' : 'DELAY';
        const timeInput = interaction.fields.getTextInputValue('new_departure_unix');
        const parsedTime = parseFlexibleTimeInput(timeInput, flight.departureUnix);
        if (parsedTime.unix === null) {
            await interaction.editReply({ content: `❌ ${parsedTime.error}` });
            return;
        }
        const nowUnix = Math.floor(Date.now() / 1000);
        const check = validateDepartureUnix(parsedTime.unix, nowUnix, false);
        if (!check.valid) {
            await interaction.editReply({ content: `❌ ${check.reason}` });
            return;
        }
        const reason = interaction.fields.getTextInputValue('reason').trim();
        const calc = recalculateTimeAndFlags(flight, parsedTime.unix, nowUnix, mode);
        const updated = await updateFlight(db, flightId, {
            ...calc.patch,
            statusReason: reason,
        });
        if (updated) {
            await syncAllFlightSurfaces(client, db, config, updated, {
                deleteReminderMsgId: calc.deleteReminderMsgId,
                deleteAnnouncementMsgId: calc.deleteAnnouncementMsgId,
            });
            await postFlightUpdate(client, config, updated, actionType, reason, parsedTime.unix);
            void recordAuditLog(client, db, config, {
                category: 'FLIGHT',
                action: 'FLIGHT_DELAYED',
                guildId: config.discord.guildId,
                actorId: interaction.user.id,
                flightId,
                summary: `Marked VS${updated.flightNumber} as ${actionType} to <t:${parsedTime.unix}:F>`,
                details: {
                    flightNumber: `VS${updated.flightNumber}`,
                    actionType,
                    reason,
                    newDepartureUnix: parsedTime.unix,
                },
            });
        }
        await interaction.editReply({
            content: `✅ Flight marked **${actionType}** to <t:${parsedTime.unix}:F>. Timeline mathematically recalculated, every surface synced, and public update posted.`,
        });
        return;
    }
    // Cancel Flight Modal
    if (action === 'cm') {
        const reason = interaction.fields.getTextInputValue('reason').trim();
        const updated = await updateFlight(db, flightId, {
            status: FlightStatus.CANCELLED,
            statusReason: reason,
        });
        if (updated) {
            const [crew, bookings] = await Promise.all([
                getCrewList(db, flightId),
                getBookingsList(db, flightId),
            ]);
            await cleanupCompletedFlightArtifacts(client, config, updated);
            const cancelNoticeMsgId = await postFlightUpdate(client, config, updated, 'Cancelled', reason);
            const cancelDeleteUnix = Math.floor(Date.now() / 1000) + 86_400;
            const withNotice = (await updateFlight(db, flightId, {
                cancelNoticeMsgId,
                cancelNoticeDeleteAtUnix: cancelNoticeMsgId ? cancelDeleteUnix : null,
                cancelNoticeDeleted: false,
            })) ?? updated;
            const newDmId = await upsertHostDashboardDm(client, withNotice, crew, bookings, true);
            if (newDmId && newDmId !== withNotice.hostDmMsgId) {
                await updateFlight(db, flightId, { hostDmMsgId: newDmId });
            }
            void recordAuditLog(client, db, config, {
                category: 'FLIGHT',
                action: 'FLIGHT_CANCELLED',
                guildId: config.discord.guildId,
                actorId: interaction.user.id,
                flightId,
                summary: `Cancelled Flight VS${updated.flightNumber}`,
                details: {
                    flightNumber: `VS${updated.flightNumber}`,
                    reason,
                    affectedBookings: bookings.length,
                    affectedCrew: crew.length,
                },
            });
        }
        await interaction.editReply({
            content: '✅ Flight cancelled! All flight messages, thread, and scheduled event have been deleted; the cancellation notice will auto-delete after 24 hours.',
        });
        return;
    }
    // Complete Flight Modal
    if (action === 'pm') {
        const totalPaxRaw = Number(interaction.fields.getTextInputValue('total_pax').trim());
        if (!Number.isInteger(totalPaxRaw) || totalPaxRaw < 0) {
            await interaction.editReply({ content: '❌ Total Pax must be a valid non-negative integer.' });
            return;
        }
        const flightRating = interaction.fields.getTextInputValue('flight_rating').trim();
        const remarksInput = interaction.fields.getTextInputValue('remarks')?.trim();
        const finalRemarks = remarksInput || flight.remarks || 'None';
        const updated = await updateFlight(db, flightId, {
            status: FlightStatus.COMPLETED,
            totalPax: totalPaxRaw,
            flightRating,
            remarks: finalRemarks,
        });
        if (updated) {
            const [crew, bookings] = await Promise.all([
                getCrewList(db, flightId),
                getBookingsList(db, flightId),
            ]);
            await cleanupCompletedFlightArtifacts(client, config, updated);
            await postFlightLog(client, config, updated, crew, totalPaxRaw, flightRating, finalRemarks);
            const newDmId = await upsertHostDashboardDm(client, updated, crew, bookings, true);
            if (newDmId && newDmId !== updated.hostDmMsgId) {
                await updateFlight(db, flightId, { hostDmMsgId: newDmId });
            }
            void recordAuditLog(client, db, config, {
                category: 'FLIGHT',
                action: 'FLIGHT_COMPLETED',
                guildId: config.discord.guildId,
                actorId: interaction.user.id,
                flightId,
                summary: `Completed Flight VS${updated.flightNumber} (Pax: ${totalPaxRaw}, Rating: ${flightRating})`,
                details: {
                    flightNumber: `VS${updated.flightNumber}`,
                    totalPax: totalPaxRaw,
                    flightRating,
                    crewCount: crew.length,
                },
            });
        }
        await interaction.editReply({
            content: '✅ Flight completed! Artifacts cleaned up, Flight Log posted, and Firestore records preserved permanently.',
        });
    }
}
