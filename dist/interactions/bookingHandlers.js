import { MessageFlags } from 'discord.js';
import { FlightStatus } from '../types/flight.js';
import { extractMemberRoleIds, selectHighestCabinClass } from '../utils/permissions.js';
import { formatCabinClassName } from '../templates/messages.js';
import { renderBoardingPass } from '../canvas/boardingPass.js';
import { createBookingAtomic, deleteBookingAtomic, getCrewList, getFlight, updateFlight, } from '../services/flightService.js';
import { buildBookingCancelComponents, buildBookingDmEmbed, createBoardingPassAttachment, syncFlightBoard, upsertHostDashboardDm, } from '../services/discordSyncService.js';
export async function handleBookingButton(interaction, action, flightId, client, db, config) {
    if (action === 'cx') {
        await interaction.deferUpdate();
        const flight = await getFlight(db, flightId);
        if (!flight) {
            await interaction.followUp({
                content: '❌ This flight no longer exists.',
                flags: MessageFlags.Ephemeral,
            });
            return;
        }
        const cancelResult = await deleteBookingAtomic(db, flightId, interaction.user.id);
        if (cancelResult.outcome === 'FLIGHT_CLOSED') {
            await interaction.followUp({
                content: `❌ Bookings cannot be cancelled because the flight is **${flight.status}**.`,
                flags: MessageFlags.Ephemeral,
            });
            return;
        }
        if (cancelResult.outcome === 'NOT_FOUND') {
            await interaction.followUp({
                content: 'ℹ️ This booking was already cancelled.',
                flags: MessageFlags.Ephemeral,
            });
            return;
        }
        try {
            await interaction.editReply({
                content: `Booking for **VS${flight.flightNumber}** has been cancelled.`,
                components: buildBookingCancelComponents(flightId, true),
            });
        }
        catch {
            // Ignore if original ephemeral/DM edit cannot apply
        }
        const crew = await getCrewList(db, flightId);
        await syncFlightBoard(client, config, flight, cancelResult.totalBookings, false);
        const newDmId = await upsertHostDashboardDm(client, flight, crew, cancelResult.totalBookings);
        if (newDmId && newDmId !== flight.hostDmMsgId) {
            await updateFlight(db, flightId, { hostDmMsgId: newDmId });
        }
        return;
    }
    if (action !== 'go') {
        await interaction.reply({ content: '❌ Unknown booking action.', flags: MessageFlags.Ephemeral });
        return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const flight = await getFlight(db, flightId);
    if (!flight) {
        await interaction.editReply({ content: '❌ This flight no longer exists.' });
        return;
    }
    if (flight.status === FlightStatus.LINK_CLOSED ||
        flight.status === FlightStatus.CANCELLED ||
        flight.status === FlightStatus.COMPLETED) {
        await interaction.editReply({
            content: `❌ Booking is closed for **VS${flight.flightNumber}** (Status: **${flight.status}**).`,
        });
        return;
    }
    const memberRoles = extractMemberRoleIds(interaction.member);
    const selectedClass = selectHighestCabinClass(memberRoles, flight.allowedClasses, {
        classUpper: config.roles.classUpper,
        classPremium: config.roles.classPremium,
        classEconomy: config.roles.classEconomy,
    });
    if (!selectedClass) {
        await interaction.editReply({
            content: `❌ You do not hold an eligible cabin class role for this flight (**${flight.cabinClassLabel}**).`,
        });
        return;
    }
    const displayName = (interaction.member && 'displayName' in interaction.member
        ? String(interaction.member.displayName)
        : null) ||
        interaction.user.globalName ||
        interaction.user.username;
    const outcome = await createBookingAtomic(db, flightId, interaction.user.id, displayName, selectedClass);
    if (outcome.outcome === 'FLIGHT_CLOSED') {
        await interaction.editReply({
            content: '❌ Booking is no longer open for this flight.',
        });
        return;
    }
    if (outcome.outcome === 'ALREADY_BOOKED') {
        await interaction.editReply({
            content: `ℹ️ You are already booked on **VS${flight.flightNumber}** (**${formatCabinClassName(outcome.booking.cabinClass)}**, Seat \`${outcome.booking.seatCode}\`, Ref \`${outcome.booking.bookingRef}\`).`,
        });
        return;
    }
    const pngBuffer = await renderBoardingPass(flight, outcome.booking);
    const embed = buildBookingDmEmbed(flight, outcome.booking);
    const cancelRow = buildBookingCancelComponents(flightId, false);
    let dmDelivered = false;
    try {
        await interaction.user.send({
            embeds: [embed],
            files: [createBoardingPassAttachment(pngBuffer)],
            components: cancelRow,
        });
        dmDelivered = true;
    }
    catch {
        dmDelivered = false;
    }
    const crew = await getCrewList(db, flightId);
    await syncFlightBoard(client, config, flight, outcome.totalBookings, false);
    const newDmId = await upsertHostDashboardDm(client, flight, crew, outcome.totalBookings);
    if (newDmId && newDmId !== flight.hostDmMsgId) {
        await updateFlight(db, flightId, { hostDmMsgId: newDmId });
    }
    if (dmDelivered) {
        await interaction.editReply({
            content: `✅ Confirmed! Your **${formatCabinClassName(outcome.booking.cabinClass)}** booking (\`${outcome.booking.bookingRef}\`, Seat \`${outcome.booking.seatCode}\`) and Boarding Pass have been sent to your DMs.`,
        });
    }
    else {
        await interaction.editReply({
            content: `✅ Confirmed! Your DMs appear to be disabled, so your **Boarding Pass** is attached below:`,
            embeds: [embed],
            files: [createBoardingPassAttachment(pngBuffer)],
            components: cancelRow,
        });
    }
}
