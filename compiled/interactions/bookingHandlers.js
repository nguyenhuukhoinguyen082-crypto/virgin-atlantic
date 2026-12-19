import { MessageFlags } from 'discord.js';
import { FlightStatus } from '../types/flight.js';
import { extractMemberRoleIds, selectHighestCabinClass } from '../utils/permissions.js';
import { formatCabinClassName } from '../templates/messages.js';
import { renderBoardingPass } from '../canvas/boardingPass.js';
import { createBookingAtomic, deleteBookingAtomic, getBookingsList, getCrewList, getFlight, updateFlight, } from '../services/flightService.js';
import { buildBookingCancelComponents, buildBookingDmEmbed, createBoardingPassAttachment, syncFlightBoard, upsertHostDashboardDm, } from '../services/discordSyncService.js';
import { recordAuditLog } from '../services/auditService.js';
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
        const [crew, bookings] = await Promise.all([
            getCrewList(db, flightId),
            getBookingsList(db, flightId),
        ]);
        await syncFlightBoard(client, config, flight, cancelResult.totalBookings);
        const newDmId = await upsertHostDashboardDm(client, flight, crew, bookings);
        if (newDmId && newDmId !== flight.hostDmMsgId) {
            await updateFlight(db, flightId, { hostDmMsgId: newDmId });
        }
        void recordAuditLog(client, db, config, {
            category: 'BOOKING',
            action: 'BOOKING_CANCELLED',
            guildId: interaction.guildId ?? config.discord.guildId,
            actorId: interaction.user.id,
            targetUserId: interaction.user.id,
            flightId,
            summary: `Passenger cancelled booking on VS${flight.flightNumber}`,
            details: {
                flightNumber: `VS${flight.flightNumber}`,
                totalBookings: cancelResult.totalBookings,
            },
        });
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
            content: '❌ Booking is no longer open for this flight because check-in link has closed.',
        });
        return;
    }
    if (outcome.outcome === 'ALREADY_BOOKED') {
        const openLinkHint = flight.status === FlightStatus.CHECKIN_OPEN && flight.privateServerLink
            ? `\n\n🟢 **Check-in is open now!** [Join Private Server](${flight.privateServerLink})${flight.linkCloseUnix ? ` (Closes <t:${flight.linkCloseUnix}:R>)` : ''}`
            : '';
        await interaction.editReply({
            content: `ℹ️ You are already booked on **VS${flight.flightNumber}** (**${formatCabinClassName(outcome.booking.cabinClass)}**, Seat \`${outcome.booking.seatCode}\`, Ref \`${outcome.booking.bookingRef}\`).${openLinkHint}`,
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
    const [crew, bookings] = await Promise.all([
        getCrewList(db, flightId),
        getBookingsList(db, flightId),
    ]);
    await syncFlightBoard(client, config, flight, outcome.totalBookings, false);
    const newDmId = await upsertHostDashboardDm(client, flight, crew, bookings);
    if (newDmId && newDmId !== flight.hostDmMsgId) {
        await updateFlight(db, flightId, { hostDmMsgId: newDmId });
    }
    void recordAuditLog(client, db, config, {
        category: 'BOOKING',
        action: 'BOOKING_CREATED',
        guildId: interaction.guildId ?? config.discord.guildId,
        actorId: interaction.user.id,
        targetUserId: interaction.user.id,
        flightId,
        summary: `Booked VS${flight.flightNumber} (${formatCabinClassName(outcome.booking.cabinClass)}, Seat ${outcome.booking.seatCode})`,
        details: {
            flightNumber: `VS${flight.flightNumber}`,
            bookingRef: outcome.booking.bookingRef,
            cabinClass: formatCabinClassName(outcome.booking.cabinClass),
            seatCode: outcome.booking.seatCode,
            dmDelivered,
            totalBookings: outcome.totalBookings,
        },
    });
    const checkInNotice = flight.status === FlightStatus.CHECKIN_OPEN && flight.privateServerLink
        ? `\n\n🟢 **Check-in is already OPEN!** Join here before it closes <t:${flight.linkCloseUnix ?? flight.departureUnix + 600}:R>: ${flight.privateServerLink}`
        : '';
    if (dmDelivered) {
        await interaction.editReply({
            content: `✅ Confirmed! Your **${formatCabinClassName(outcome.booking.cabinClass)}** booking (\`${outcome.booking.bookingRef}\`, Seat \`${outcome.booking.seatCode}\`) and Boarding Pass have been sent to your DMs.${checkInNotice}`,
        });
    }
    else {
        await interaction.editReply({
            content: `✅ Confirmed! Your DMs appear to be disabled, so your **Boarding Pass** is attached below:${checkInNotice}`,
            embeds: [embed],
            files: [createBoardingPassAttachment(pngBuffer)],
            components: cancelRow,
        });
    }
}
