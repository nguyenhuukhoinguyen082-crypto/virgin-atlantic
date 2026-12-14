import { ActionRowBuilder, MessageFlags, ModalBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle, } from 'discord.js';
import { FlightStatus } from '../types/flight.js';
import { buildCustomId } from '../utils/customId.js';
import { isValidHttpUrl, normalizeFlightNumber, normalizeIata, validateDepartureUnix, } from '../templates/messages.js';
import { resolveCabinClassPreset } from '../utils/permissions.js';
import { getBookingsList, getCrewList, getFlight, updateFlight, } from '../services/flightService.js';
import { cleanupCompletedFlightArtifacts, deleteOrCompleteScheduledEvent, disableCrewPanel, postFlightLog, postFlightUpdate, postServerLinkUpdateInThread, syncBriefingMessage, syncFlightBoard, syncGuildScheduledEvent, upsertHostDashboardDm, } from '../services/discordSyncService.js';
import { computeDelayResetFlags } from '../services/schedulerService.js';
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
async function syncAllFlightSurfaces(client, db, config, flight, disabled = false) {
    const [crew, bookings] = await Promise.all([
        getCrewList(db, flight.flightId),
        getBookingsList(db, flight.flightId),
    ]);
    await Promise.all([
        syncGuildScheduledEvent(client, config, flight),
        syncBriefingMessage(client, config, flight, crew),
        syncFlightBoard(client, config, flight, bookings.length, disabled),
    ]);
    const newDmId = await upsertHostDashboardDm(client, flight, crew, bookings.length, disabled);
    if (newDmId && newDmId !== flight.hostDmMsgId) {
        return (await updateFlight(db, flight.flightId, { hostDmMsgId: newDmId })) ?? flight;
    }
    return flight;
}
export async function handleHostButton(interaction, action, flightId, db) {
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
    if (action === 'ed') {
        const select = new StringSelectMenuBuilder()
            .setCustomId(buildCustomId('host', 'es', flightId))
            .setPlaceholder('Choose which section to edit...')
            .addOptions({ label: 'Core Flight Info', description: 'Flight #, Callsign, Aircraft, Island, Terminal', value: 'core' }, { label: 'Departure Airport', description: 'Departure IATA, Airport Name, City, Country', value: 'dep' }, { label: 'Arrival Airport', description: 'Arrival IATA, Airport Name, City, Country', value: 'arr' }, { label: 'Operations & Remarks', description: 'In-Game Route, Cabin Classes, Amenities, Remarks, Unix Time', value: 'ops' });
        await interaction.reply({
            content: `Select which section of **VS${flight.flightNumber}** you want to edit:`,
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
            .addComponents(makeInput('action_type', 'Type: Delayed or Rescheduled', TextInputStyle.Short, true, 'Delayed', 20), makeInput('new_departure_unix', 'New Departure Unix Timestamp (seconds)', TextInputStyle.Short, true, String(flight.departureUnix), 20), makeInput('reason', 'Reason for delay or reschedule', TextInputStyle.Paragraph, true, undefined, 400));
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
export async function handleHostSelectMenu(interaction, action, flightId, db) {
    if (action !== 'es')
        return;
    const flight = await getFlight(db, flightId);
    if (!flight) {
        await interaction.reply({ content: '❌ Flight not found.', flags: MessageFlags.Ephemeral });
        return;
    }
    if (interaction.user.id !== flight.hostId) {
        await interaction.reply({ content: '❌ Host authorization failed.', flags: MessageFlags.Ephemeral });
        return;
    }
    const category = interaction.values[0];
    if (category === 'core') {
        const modal = new ModalBuilder()
            .setCustomId(buildCustomId('host', 'em', flightId, 'core'))
            .setTitle(`Edit Core Info — VS${flight.flightNumber}`)
            .addComponents(makeInput('flight_number', 'Flight Number', TextInputStyle.Short, true, flight.flightNumber, 20), makeInput('callsign', 'Callsign', TextInputStyle.Short, true, flight.callsign, 30), makeInput('aircraft', 'Aircraft', TextInputStyle.Short, true, flight.aircraft, 100), makeInput('island_name', 'Island Name', TextInputStyle.Short, true, flight.islandName, 100), makeInput('terminal', 'Terminal', TextInputStyle.Short, true, flight.terminal, 40));
        await interaction.showModal(modal);
        return;
    }
    if (category === 'dep') {
        const modal = new ModalBuilder()
            .setCustomId(buildCustomId('host', 'em', flightId, 'dep'))
            .setTitle(`Edit Departure — VS${flight.flightNumber}`)
            .addComponents(makeInput('dep_iata', 'Departure IATA', TextInputStyle.Short, true, flight.depIata, 4), makeInput('dep_airport', 'Departure Airport', TextInputStyle.Short, true, flight.depAirport, 120), makeInput('dep_city', 'Departure City', TextInputStyle.Short, true, flight.depCity, 80), makeInput('dep_country', 'Departure Country', TextInputStyle.Short, true, flight.depCountry, 80));
        await interaction.showModal(modal);
        return;
    }
    if (category === 'arr') {
        const modal = new ModalBuilder()
            .setCustomId(buildCustomId('host', 'em', flightId, 'arr'))
            .setTitle(`Edit Arrival — VS${flight.flightNumber}`)
            .addComponents(makeInput('arr_iata', 'Arrival IATA', TextInputStyle.Short, true, flight.arrIata, 4), makeInput('arr_airport', 'Arrival Airport', TextInputStyle.Short, true, flight.arrAirport, 120), makeInput('arr_city', 'Arrival City', TextInputStyle.Short, true, flight.arrCity, 80), makeInput('arr_country', 'Arrival Country', TextInputStyle.Short, true, flight.arrCountry, 80));
        await interaction.showModal(modal);
        return;
    }
    if (category === 'ops') {
        const modal = new ModalBuilder()
            .setCustomId(buildCustomId('host', 'em', flightId, 'ops'))
            .setTitle(`Edit Operations — VS${flight.flightNumber}`)
            .addComponents(makeInput('in_game_route', 'In-Game Route', TextInputStyle.Short, true, flight.inGameRoute, 120), makeInput('cabin_class', 'Cabin Class (ALL / UPPER_PREMIUM / UPPER / PREMIUM / ECONOMY or custom)', TextInputStyle.Short, true, flight.cabinClassLabel, 100), makeInput('in_flight_amenities', 'In-Flight Amenities', TextInputStyle.Short, true, flight.inFlightAmenities, 200), makeInput('remarks', 'Remarks', TextInputStyle.Short, false, flight.remarks, 200), makeInput('departure_unix', 'Departure Unix Seconds', TextInputStyle.Short, true, String(flight.departureUnix), 20));
        await interaction.showModal(modal);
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
    if (action === 'em') {
        let patch = {};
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
            const unixRaw = Number(interaction.fields.getTextInputValue('departure_unix').trim());
            const check = validateDepartureUnix(unixRaw, Math.floor(Date.now() / 1000), false);
            if (!check.valid) {
                await interaction.editReply({ content: `❌ ${check.reason}` });
                return;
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
            patch = {
                inGameRoute: interaction.fields.getTextInputValue('in_game_route').trim(),
                cabinClassLabel: preset ? preset.label : cabinInput,
                ...(preset ? { allowedClasses: preset.allowedClasses } : {}),
                inFlightAmenities: interaction.fields.getTextInputValue('in_flight_amenities').trim(),
                remarks: interaction.fields.getTextInputValue('remarks')?.trim() || 'None',
                departureUnix: unixRaw,
            };
        }
        const updated = await updateFlight(db, flightId, patch);
        if (updated) {
            await syncAllFlightSurfaces(client, db, config, updated, false);
        }
        await interaction.editReply({ content: '✅ Flight details updated and synced across Discord!' });
        return;
    }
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
            const [crew, bookings] = await Promise.all([
                getCrewList(db, flightId),
                getBookingsList(db, flightId),
            ]);
            const newDmId = await upsertHostDashboardDm(client, updated, crew, bookings.length, false);
            if (newDmId && newDmId !== updated.hostDmMsgId) {
                await updateFlight(db, flightId, { hostDmMsgId: newDmId });
            }
            if (updated.staffPingSent) {
                await postServerLinkUpdateInThread(client, updated);
            }
        }
        await interaction.editReply({ content: '✅ Private Server Link saved!' });
        return;
    }
    if (action === 'dm') {
        const rawType = interaction.fields.getTextInputValue('action_type').trim().toLowerCase();
        const actionType = rawType.includes('resched') ? 'Rescheduled' : 'Delayed';
        const nextStatus = actionType === 'Rescheduled' ? FlightStatus.RESCHEDULED : FlightStatus.DELAYED;
        const newUnix = Number(interaction.fields.getTextInputValue('new_departure_unix').trim());
        const nowUnix = Math.floor(Date.now() / 1000);
        const check = validateDepartureUnix(newUnix, nowUnix, false);
        if (!check.valid) {
            await interaction.editReply({ content: `❌ ${check.reason}` });
            return;
        }
        const reason = interaction.fields.getTextInputValue('reason').trim();
        const resets = computeDelayResetFlags(newUnix, nowUnix, {
            reminderSent: flight.reminderSent,
            staffPingSent: flight.staffPingSent,
        });
        const updated = await updateFlight(db, flightId, {
            departureUnix: newUnix,
            status: nextStatus,
            statusReason: reason,
            ...resets,
        });
        if (updated) {
            await syncAllFlightSurfaces(client, db, config, updated, false);
            await postFlightUpdate(client, config, updated, actionType, reason, newUnix);
        }
        await interaction.editReply({
            content: `✅ Flight marked **${actionType}** to <t:${newUnix}:F> and update posted.`,
        });
        return;
    }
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
            await Promise.all([
                deleteOrCompleteScheduledEvent(client, config, updated),
                syncFlightBoard(client, config, updated, bookings.length, true),
                disableCrewPanel(client, updated),
                postFlightUpdate(client, config, updated, 'Cancelled', reason),
            ]);
            const newDmId = await upsertHostDashboardDm(client, updated, crew, bookings.length, true);
            if (newDmId && newDmId !== updated.hostDmMsgId) {
                await updateFlight(db, flightId, { hostDmMsgId: newDmId });
            }
        }
        await interaction.editReply({
            content: '✅ Flight cancelled, event removed, buttons disabled, and update posted.',
        });
        return;
    }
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
            const newDmId = await upsertHostDashboardDm(client, updated, crew, bookings.length, true);
            if (newDmId && newDmId !== updated.hostDmMsgId) {
                await updateFlight(db, flightId, { hostDmMsgId: newDmId });
            }
        }
        await interaction.editReply({
            content: '✅ Flight completed! Artifacts cleaned up, Flight Log posted, and Firestore records preserved permanently.',
        });
    }
}
