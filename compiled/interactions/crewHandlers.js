import { MessageFlags } from 'discord.js';
import { CrewRoleType, FlightStatus } from '../types/flight.js';
import { extractMemberRoleIds, hasAnyRole } from '../utils/permissions.js';
import { claimCrewAtomic, getBookingsList, getFlight, removeCrewAtomic, updateFlight, } from '../services/flightService.js';
import { notifyPromotedCrewMember, syncBriefingMessage, upsertHostDashboardDm, } from '../services/discordSyncService.js';
import { recordAuditLog } from '../services/auditService.js';
function getRoleConfigForAction(action, config) {
    switch (action) {
        case 'fd':
            return {
                targetRole: CrewRoleType.FLIGHT_DECK,
                allowedRoles: config.roles.flightDeck,
                label: 'Flight Deck',
            };
        case 'cc':
            return {
                targetRole: CrewRoleType.CABIN_CREW,
                allowedRoles: config.roles.cabinCrew,
                label: 'Cabin Crew',
            };
        case 'gc':
            return {
                targetRole: CrewRoleType.GROUND_CREW,
                allowedRoles: config.roles.groundCrew,
                label: 'Ground Crew',
            };
        default:
            return null;
    }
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
export async function handleCrewButton(interaction, action, flightId, client, db, config) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const flight = await getFlight(db, flightId);
    if (!flight) {
        await interaction.editReply({ content: '❌ This flight no longer exists.' });
        return;
    }
    if (flight.status === FlightStatus.CANCELLED || flight.status === FlightStatus.COMPLETED) {
        await interaction.editReply({
            content: `❌ Crew changes are closed because this flight is **${flight.status}**.`,
        });
        return;
    }
    if (action === 'rm') {
        const removal = await removeCrewAtomic(db, flightId, interaction.user.id);
        if (!removal.removed) {
            await interaction.editReply({
                content: 'ℹ️ You do not currently hold any crew or backup slot on this flight.',
            });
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
                guildId: interaction.guildId ?? config.discord.guildId,
                actorId: 'SYSTEM',
                targetUserId: removal.promotedUserId,
                flightId,
                summary: `Auto-promoted backup crew to ${roleLabel(removal.promotedRole)} on VS${flight.flightNumber}`,
                details: {
                    flightNumber: `VS${flight.flightNumber}`,
                    promotedRole: roleLabel(removal.promotedRole),
                    replacedUserId: interaction.user.id,
                },
            });
        }
        void recordAuditLog(client, db, config, {
            category: 'CREW',
            action: 'CREW_DROPPED',
            guildId: interaction.guildId ?? config.discord.guildId,
            actorId: interaction.user.id,
            targetUserId: interaction.user.id,
            flightId,
            summary: `Crew member dropped ${roleLabel(removal.removedRole)} on VS${flight.flightNumber}`,
            details: {
                flightNumber: `VS${flight.flightNumber}`,
                roleType: roleLabel(removal.removedRole),
                promotedUserId: removal.promotedUserId ?? null,
            },
        });
        const promotedText = removal.promotedUserId
            ? ` <@${removal.promotedUserId}> has been automatically promoted from Backup Staff to **${roleLabel(removal.promotedRole)}**.`
            : '';
        await interaction.editReply({
            content: `✅ Removed you from **${roleLabel(removal.removedRole)}** on **VS${flight.flightNumber}**.${promotedText}`,
        });
        return;
    }
    const roleMeta = getRoleConfigForAction(action, config);
    if (!roleMeta) {
        await interaction.editReply({ content: '❌ Unknown crew action.' });
        return;
    }
    const memberRoles = extractMemberRoleIds(interaction.member);
    if (!hasAnyRole(memberRoles, roleMeta.allowedRoles)) {
        await interaction.editReply({
            content: `❌ You do not hold the required Discord role to claim **${roleMeta.label}**.`,
        });
        return;
    }
    const claim = await claimCrewAtomic(db, flightId, interaction.user.id, roleMeta.targetRole);
    if (claim.outcome === 'ALREADY_CLAIMED') {
        await interaction.editReply({
            content: `⚠️ You already hold a **${roleLabel(claim.existingRole)}** slot on this flight. Click **Remove from Flight** first if you want to switch.`,
        });
        return;
    }
    const bookings = await getBookingsList(db, flightId);
    await syncBriefingMessage(client, config, flight, claim.crew);
    const newDmId = await upsertHostDashboardDm(client, flight, claim.crew, bookings);
    if (newDmId && newDmId !== flight.hostDmMsgId) {
        await updateFlight(db, flightId, { hostDmMsgId: newDmId });
    }
    if (claim.outcome === 'BACKUP') {
        void recordAuditLog(client, db, config, {
            category: 'CREW',
            action: 'CREW_BACKUP_OVERFLOW',
            guildId: interaction.guildId ?? config.discord.guildId,
            actorId: interaction.user.id,
            targetUserId: interaction.user.id,
            flightId,
            summary: `Placed on Backup Staff (${roleMeta.label} full) on VS${flight.flightNumber}`,
            details: {
                flightNumber: `VS${flight.flightNumber}`,
                intendedRole: roleMeta.label,
            },
        });
        await interaction.editReply({
            content: `ℹ️ **${roleMeta.label}** is currently full (**2/2**), so you have been placed on **Backup Staff** for **VS${flight.flightNumber}**. You will be automatically promoted if a slot opens.`,
        });
    }
    else {
        void recordAuditLog(client, db, config, {
            category: 'CREW',
            action: 'CREW_CLAIMED',
            guildId: interaction.guildId ?? config.discord.guildId,
            actorId: interaction.user.id,
            targetUserId: interaction.user.id,
            flightId,
            summary: `Claimed ${roleMeta.label} slot on VS${flight.flightNumber}`,
            details: {
                flightNumber: `VS${flight.flightNumber}`,
                roleType: roleMeta.label,
            },
        });
        await interaction.editReply({
            content: `✅ You have claimed **${roleMeta.label}** on **VS${flight.flightNumber}**!`,
        });
    }
}
