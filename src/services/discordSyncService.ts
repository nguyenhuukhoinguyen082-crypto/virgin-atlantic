import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  GuildScheduledEventEntityType,
  GuildScheduledEventPrivacyLevel,
  GuildScheduledEventStatus,
  ThreadAutoArchiveDuration,
  type Client,
  type GuildTextBasedChannel,
  type TextChannel,
} from 'discord.js';
import type { BotConfig } from '../config/env.js';
import {
  CrewRoleType,
  FlightStatus,
  type BookingRecord,
  type CrewRecord,
  type FlightRecord,
} from '../types/flight.js';
import { buildCustomId } from '../utils/customId.js';
import { logger } from '../utils/logger.js';
import {
  formatCabinClassName,
  formatEventLocation,
  formatEventName,
  formatThreadName,
  renderBriefingMessage,
  renderEventDescription,
  renderFlightAnnouncementMessage,
  renderFlightBoardMessage,
  renderFlightLogMessage,
  renderFlightReminderMessage,
  renderFlightUpdateMessage,
} from '../templates/messages.js';

async function fetchTextChannel(
  client: Client,
  channelId: string,
): Promise<GuildTextBasedChannel | null> {
  try {
    const ch = await client.channels.fetch(channelId);
    if (ch && ch.isTextBased() && !ch.isDMBased()) {
      return ch;
    }
    return null;
  } catch (err) {
    logger.warn('DiscordSync', `Failed to fetch channel ${channelId}`, err);
    return null;
  }
}

export function buildCrewPanelComponents(
  flightId: string,
  disabled: boolean = false,
): ActionRowBuilder<ButtonBuilder>[] {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(buildCustomId('crew', 'fd', flightId))
      .setLabel('Flight Deck')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(buildCustomId('crew', 'cc', flightId))
      .setLabel('Cabin Crew')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(buildCustomId('crew', 'gc', flightId))
      .setLabel('Ground Crew')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(buildCustomId('crew', 'rm', flightId))
      .setLabel('Remove from Flight')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disabled),
  );
  return [row];
}

export function buildFlightBoardComponents(
  flightId: string,
  bookingCount: number,
  disabled: boolean = false,
): ActionRowBuilder<ButtonBuilder>[] {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(buildCustomId('book', 'go', flightId))
      .setLabel(`Book Flight (${bookingCount} Booked)`)
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled),
  );
  return [row];
}

export function buildBookingCancelComponents(
  flightId: string,
  disabled: boolean = false,
): ActionRowBuilder<ButtonBuilder>[] {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(buildCustomId('book', 'cx', flightId))
      .setLabel(disabled ? 'Booking Cancelled' : 'Cancel Booking')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disabled),
  );
  return [row];
}

export function buildBookingDmEmbed(
  flight: FlightRecord,
  booking: BookingRecord,
): EmbedBuilder {
  return new EmbedBuilder()
    .setColor(0xe10a0a)
    .setTitle(`Virgin Atlantic Boarding Pass — VS${flight.flightNumber}`)
    .setDescription(
      `Your seat is confirmed on **${flight.depIata} → ${flight.arrIata}**.\nPlease present your boarding pass at **${flight.islandName}, Terminal ${flight.terminal}**.`,
    )
    .addFields(
      { name: 'Booking Reference', value: `\`${booking.bookingRef}\``, inline: true },
      { name: 'Cabin Class', value: formatCabinClassName(booking.cabinClass), inline: true },
      { name: 'Seat', value: `\`${booking.seatCode}\``, inline: true },
      { name: 'Aircraft', value: flight.aircraft, inline: true },
      { name: 'Check-In Time', value: `<t:${flight.departureUnix}:F> (<t:${flight.departureUnix}:R>)`, inline: false },
    )
    .setImage('attachment://boarding-pass.png')
    .setFooter({ text: 'Virgin Atlantic — See the world differently' });
}

export function buildHostDashboardEmbed(
  flight: FlightRecord,
  crew: readonly CrewRecord[],
  bookingCount: number,
): EmbedBuilder {
  const fdCount = crew.filter((c) => c.roleType === CrewRoleType.FLIGHT_DECK).length;
  const ccCount = crew.filter((c) => c.roleType === CrewRoleType.CABIN_CREW).length;
  const gcCount = crew.filter((c) => c.roleType === CrewRoleType.GROUND_CREW).length;
  const backupCount = crew.filter((c) => c.roleType === CrewRoleType.BACKUP).length;

  const colorMap: Record<FlightStatus, number> = {
    [FlightStatus.SCHEDULED]: 0xe10a0a,
    [FlightStatus.DELAYED]: 0xf59e0b,
    [FlightStatus.RESCHEDULED]: 0xf59e0b,
    [FlightStatus.CHECKIN_OPEN]: 0x10b981,
    [FlightStatus.LINK_CLOSED]: 0x6366f1,
    [FlightStatus.CANCELLED]: 0x6b7280,
    [FlightStatus.COMPLETED]: 0x4a0d4e,
  };

  return new EmbedBuilder()
    .setColor(colorMap[flight.status] ?? 0xe10a0a)
    .setTitle(`Host Dashboard — VS${flight.flightNumber} (${flight.depIata} → ${flight.arrIata})`)
    .addFields(
      { name: 'Status', value: `**${flight.status}**`, inline: true },
      { name: 'Callsign', value: flight.callsign, inline: true },
      { name: 'Aircraft', value: flight.aircraft, inline: true },
      { name: 'Departure', value: `<t:${flight.departureUnix}:F> (<t:${flight.departureUnix}:R>)`, inline: false },
      {
        name: 'Route & Terminal',
        value: `${flight.depAirport} (${flight.depIata}) → ${flight.arrAirport} (${flight.arrIata})\n${flight.islandName} • Terminal ${flight.terminal}`,
        inline: false,
      },
      {
        name: 'Crew Roster',
        value: `Flight Deck: **${fdCount}/2** | Cabin Crew: **${ccCount}/2** | Ground Crew: **${gcCount}/2** | Backup: **${backupCount}**`,
        inline: false,
      },
      { name: 'Booked Passengers', value: `**${bookingCount}**`, inline: true },
      {
        name: 'Private Server Link',
        value: flight.privateServerLink ? `[Configured](${flight.privateServerLink})` : 'Not Set',
        inline: true,
      },
      { name: 'Cabin Classes', value: flight.cabinClassLabel, inline: true },
    )
    .setFooter({ text: `Flight ID: ${flight.flightId}` })
    .setTimestamp();
}

export function buildHostDashboardComponents(
  flightId: string,
  disabled: boolean = false,
): ActionRowBuilder<ButtonBuilder>[] {
  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(buildCustomId('host', 'ed', flightId))
      .setLabel('Edit Flight Details')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(buildCustomId('host', 'lk', flightId))
      .setLabel('Set Server Link')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(buildCustomId('host', 'dl', flightId))
      .setLabel('Delay / Reschedule')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
  );

  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(buildCustomId('host', 'cn', flightId))
      .setLabel('Cancel Flight')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(buildCustomId('host', 'cp', flightId))
      .setLabel('Complete Flight')
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled),
  );

  return [row1, row2];
}

export async function createGuildScheduledEvent(
  client: Client,
  config: BotConfig,
  flight: FlightRecord,
): Promise<{ eventId: string; eventLink: string } | null> {
  try {
    const guild = await client.guilds.fetch(config.discord.guildId);
    const event = await guild.scheduledEvents.create({
      name: formatEventName(flight),
      scheduledStartTime: flight.departureUnix * 1000,
      scheduledEndTime: (flight.departureUnix + 7200) * 1000,
      privacyLevel: GuildScheduledEventPrivacyLevel.GuildOnly,
      entityType: GuildScheduledEventEntityType.External,
      entityMetadata: {
        location: formatEventLocation(flight),
      },
      description: renderEventDescription(flight),
    });

    return {
      eventId: event.id,
      eventLink: event.url,
    };
  } catch (err) {
    logger.error('DiscordSync', `Failed to create scheduled event for ${flight.flightId}`, err);
    return null;
  }
}

export async function syncGuildScheduledEvent(
  client: Client,
  config: BotConfig,
  flight: FlightRecord,
): Promise<void> {
  if (!flight.eventId) return;
  try {
    const guild = await client.guilds.fetch(config.discord.guildId);
    const event = await guild.scheduledEvents.fetch(flight.eventId);
    const canEditTimes =
      event.status === GuildScheduledEventStatus.Scheduled &&
      flight.departureUnix * 1000 > Date.now();

    await event.edit({
      name: formatEventName(flight),
      description: renderEventDescription(flight),
      entityMetadata: {
        location: formatEventLocation(flight),
      },
      ...(canEditTimes
        ? {
            scheduledStartTime: flight.departureUnix * 1000,
            scheduledEndTime: (flight.departureUnix + 7200) * 1000,
          }
        : {}),
    });
  } catch (err) {
    logger.warn('DiscordSync', `Failed to sync scheduled event ${flight.eventId}`, err);
  }
}

export async function deleteOrCompleteScheduledEvent(
  client: Client,
  config: BotConfig,
  flight: FlightRecord,
): Promise<void> {
  if (!flight.eventId) return;
  try {
    const guild = await client.guilds.fetch(config.discord.guildId);
    const event = await guild.scheduledEvents.fetch(flight.eventId);
    if (event.status === GuildScheduledEventStatus.Active) {
      await event.setStatus(GuildScheduledEventStatus.Completed);
    } else if (event.status === GuildScheduledEventStatus.Scheduled) {
      await event.delete();
    }
  } catch (err) {
    logger.warn('DiscordSync', `Failed to end/delete scheduled event ${flight.eventId}`, err);
  }
}

export async function postBriefingAndThread(
  client: Client,
  config: BotConfig,
  flight: FlightRecord,
  crew: readonly CrewRecord[],
): Promise<{ briefingMsgId: string | null; briefingThreadId: string | null; crewPanelMsgId: string | null }> {
  const channel = await fetchTextChannel(client, config.channels.briefingId);
  if (!channel) {
    return { briefingMsgId: null, briefingThreadId: null, crewPanelMsgId: null };
  }

  let briefingMsgId: string | null = null;
  let briefingThreadId: string | null = null;
  let crewPanelMsgId: string | null = null;

  try {
    const msg = await channel.send({
      content: renderBriefingMessage(flight, crew, config.templateIds),
    });
    briefingMsgId = msg.id;

    try {
      const thread = await msg.startThread({
        name: formatThreadName(flight),
        autoArchiveDuration: ThreadAutoArchiveDuration.ThreeDays,
      });
      briefingThreadId = thread.id;

      const panelMsg = await thread.send({
        content: `**Crew Role Claim Panel — VS${flight.flightNumber} (${flight.depIata} - ${flight.arrIata})**\nSelect your crew position below (max 2 per role; overflow automatically joins Backup Staff):`,
        components: buildCrewPanelComponents(flight.flightId, false),
      });
      crewPanelMsgId = panelMsg.id;
    } catch (threadErr) {
      logger.error('DiscordSync', `Failed creating briefing thread for ${flight.flightId}`, threadErr);
    }
  } catch (err) {
    logger.error('DiscordSync', `Failed posting briefing message for ${flight.flightId}`, err);
  }

  return { briefingMsgId, briefingThreadId, crewPanelMsgId };
}

export async function syncBriefingMessage(
  client: Client,
  config: BotConfig,
  flight: FlightRecord,
  crew: readonly CrewRecord[],
): Promise<void> {
  if (!flight.briefingMsgId) return;
  const channel = await fetchTextChannel(client, config.channels.briefingId);
  if (!channel) return;

  try {
    const msg = await channel.messages.fetch(flight.briefingMsgId);
    await msg.edit({
      content: renderBriefingMessage(flight, crew, config.templateIds),
    });
  } catch (err) {
    logger.warn('DiscordSync', `Failed editing briefing message ${flight.briefingMsgId}`, err);
  }
}

export async function disableCrewPanel(
  client: Client,
  flight: FlightRecord,
): Promise<void> {
  if (!flight.briefingThreadId || !flight.crewPanelMsgId) return;
  try {
    const thread = await client.channels.fetch(flight.briefingThreadId);
    if (thread && thread.isTextBased()) {
      const msg = await thread.messages.fetch(flight.crewPanelMsgId);
      await msg.edit({
        components: buildCrewPanelComponents(flight.flightId, true),
      });
    }
  } catch (err) {
    logger.warn('DiscordSync', `Failed disabling crew panel for ${flight.flightId}`, err);
  }
}

export async function postFlightBoard(
  client: Client,
  config: BotConfig,
  flight: FlightRecord,
  bookingCount: number,
): Promise<string | null> {
  const channel = await fetchTextChannel(client, config.channels.flightBoardId);
  if (!channel) return null;

  try {
    const msg = await channel.send({
      content: renderFlightBoardMessage(flight, config.templateIds),
      components: buildFlightBoardComponents(flight.flightId, bookingCount, false),
    });
    return msg.id;
  } catch (err) {
    logger.error('DiscordSync', `Failed posting flight board for ${flight.flightId}`, err);
    return null;
  }
}

export async function syncFlightBoard(
  client: Client,
  config: BotConfig,
  flight: FlightRecord,
  bookingCount: number,
  disabled: boolean = false,
): Promise<void> {
  if (!flight.boardMsgId) return;
  const channel = await fetchTextChannel(client, config.channels.flightBoardId);
  if (!channel) return;

  try {
    const msg = await channel.messages.fetch(flight.boardMsgId);
    await msg.edit({
      content: renderFlightBoardMessage(flight, config.templateIds),
      components: buildFlightBoardComponents(flight.flightId, bookingCount, disabled),
    });
  } catch (err) {
    logger.warn('DiscordSync', `Failed syncing flight board ${flight.boardMsgId}`, err);
  }
}

export async function upsertHostDashboardDm(
  client: Client,
  flight: FlightRecord,
  crew: readonly CrewRecord[],
  bookingCount: number,
  disabled: boolean = false,
): Promise<string | null> {
  try {
    const user = await client.users.fetch(flight.hostId);
    const embed = buildHostDashboardEmbed(flight, crew, bookingCount);
    const components = buildHostDashboardComponents(flight.flightId, disabled);

    if (flight.hostDmMsgId) {
      try {
        const dmChannel = await user.createDM();
        const existing = await dmChannel.messages.fetch(flight.hostDmMsgId);
        await existing.edit({ embeds: [embed], components });
        return existing.id;
      } catch {
        // Fallback to sending a fresh DM if the old DM message was deleted
      }
    }

    const sent = await user.send({ embeds: [embed], components });
    return sent.id;
  } catch (err) {
    logger.warn('DiscordSync', `Could not send/update Host DM for user ${flight.hostId}`, err);
    return null;
  }
}

export async function sendUrgentHostDm(
  client: Client,
  hostId: string,
  text: string,
): Promise<void> {
  try {
    const user = await client.users.fetch(hostId);
    await user.send({ content: text });
  } catch (err) {
    logger.warn('DiscordSync', `Could not send urgent DM to host ${hostId}`, err);
  }
}

export async function notifyPromotedCrewMember(
  client: Client,
  flight: FlightRecord,
  userId: string,
  roleName: string,
): Promise<void> {
  const msg = `You have been automatically promoted from **Backup Staff** into **${roleName}** for **VS${flight.flightNumber} (${flight.depIata} → ${flight.arrIata})**!`;
  try {
    const user = await client.users.fetch(userId);
    await user.send({ content: msg });
  } catch {
    // Fallback notification inside briefing thread if DMs are locked
    if (flight.briefingThreadId) {
      try {
        const thread = await client.channels.fetch(flight.briefingThreadId);
        if (thread && thread.isTextBased() && 'send' in thread) {
          await (thread as TextChannel).send({ content: `<@${userId}> ${msg}` });
        }
      } catch (err) {
        logger.warn('DiscordSync', `Failed thread fallback promotion notice for ${userId}`, err);
      }
    }
  }
}

export async function postReminderMessage(
  client: Client,
  config: BotConfig,
  flight: FlightRecord,
): Promise<string | null> {
  const channel = await fetchTextChannel(client, config.channels.reminderId);
  if (!channel) return null;

  try {
    const msg = await channel.send({
      content: renderFlightReminderMessage(flight, config.templateIds),
    });
    return msg.id;
  } catch (err) {
    logger.error('DiscordSync', `Failed posting reminder for ${flight.flightId}`, err);
    return null;
  }
}

export async function postThreadStaffPing(
  client: Client,
  flight: FlightRecord,
  crew: readonly CrewRecord[],
): Promise<void> {
  if (!flight.briefingThreadId) return;
  try {
    const thread = await client.channels.fetch(flight.briefingThreadId);
    if (!thread || !thread.isTextBased() || !('send' in thread)) return;

    const uniqueUserIds = Array.from(
      new Set([flight.hostId, ...crew.map((c) => c.userId)]),
    );
    const mentions = uniqueUserIds.map((id) => `<@${id}>`).join(' ');

    if (flight.privateServerLink) {
      await (thread as TextChannel).send({
        content: `**T-30 Minutes Staff Briefing Ping — VS${flight.flightNumber}**\n${mentions}\n\n**Private Server Link:** ${flight.privateServerLink}`,
      });
    } else {
      await (thread as TextChannel).send({
        content: `**T-30 Minutes Staff Briefing Ping — VS${flight.flightNumber}**\n${mentions}\n\n⚠️ **Private Server Link has not been set yet.** <@${flight.hostId}>, please set it now via your Host DM Dashboard!`,
      });
    }
  } catch (err) {
    logger.warn('DiscordSync', `Failed posting T-30m staff ping in thread ${flight.briefingThreadId}`, err);
  }
}

export async function postServerLinkUpdateInThread(
  client: Client,
  flight: FlightRecord,
): Promise<void> {
  if (!flight.briefingThreadId || !flight.privateServerLink) return;
  try {
    const thread = await client.channels.fetch(flight.briefingThreadId);
    if (thread && thread.isTextBased() && 'send' in thread) {
      await (thread as TextChannel).send({
        content: `🔗 **Private Server Link Updated by Host:** ${flight.privateServerLink}`,
      });
    }
  } catch (err) {
    logger.warn('DiscordSync', `Failed posting link update in thread ${flight.briefingThreadId}`, err);
  }
}

export async function postAnnouncementMessage(
  client: Client,
  config: BotConfig,
  flight: FlightRecord,
): Promise<string | null> {
  const channel = await fetchTextChannel(client, config.channels.announcementId);
  if (!channel) return null;

  try {
    const msg = await channel.send({
      content: renderFlightAnnouncementMessage(flight, false, config.templateIds),
    });
    return msg.id;
  } catch (err) {
    logger.error('DiscordSync', `Failed posting announcement for ${flight.flightId}`, err);
    return null;
  }
}

export async function closeAnnouncementLink(
  client: Client,
  config: BotConfig,
  flight: FlightRecord,
): Promise<void> {
  if (!flight.announcementMsgId) return;
  const channel = await fetchTextChannel(client, config.channels.announcementId);
  if (!channel) return;

  try {
    const msg = await channel.messages.fetch(flight.announcementMsgId);
    await msg.edit({
      content: renderFlightAnnouncementMessage(flight, true, config.templateIds),
    });
  } catch (err) {
    logger.warn('DiscordSync', `Failed editing announcement ${flight.announcementMsgId} to close link`, err);
  }
}

export async function postFlightUpdate(
  client: Client,
  config: BotConfig,
  flight: FlightRecord,
  actionType: 'Cancelled' | 'Delayed' | 'Rescheduled',
  reason: string,
  newUnix?: number,
): Promise<void> {
  const channel = await fetchTextChannel(client, config.channels.updatesId);
  if (!channel) return;

  try {
    await channel.send({
      content: renderFlightUpdateMessage(flight, actionType, reason, newUnix),
    });
  } catch (err) {
    logger.error('DiscordSync', `Failed posting flight update for ${flight.flightId}`, err);
  }
}

export async function postFlightLog(
  client: Client,
  config: BotConfig,
  flight: FlightRecord,
  crew: readonly CrewRecord[],
  totalPax: number,
  flightRating: string,
  remarksOverride?: string,
): Promise<void> {
  const channel = await fetchTextChannel(client, config.channels.logsId);
  if (!channel) return;

  try {
    await channel.send({
      content: renderFlightLogMessage(
        flight,
        crew,
        totalPax,
        flightRating,
        remarksOverride,
        config.templateIds,
      ),
    });
  } catch (err) {
    logger.error('DiscordSync', `Failed posting flight log for ${flight.flightId}`, err);
  }
}

async function safeDeleteMessage(
  client: Client,
  channelId: string,
  messageId: string | null,
): Promise<void> {
  if (!messageId) return;
  try {
    const ch = await fetchTextChannel(client, channelId);
    if (!ch) return;
    const msg = await ch.messages.fetch(messageId);
    await msg.delete();
  } catch (err) {
    logger.warn('DiscordSync', `Skipped deleting message ${messageId} in ${channelId}`, err);
  }
}

export async function cleanupCompletedFlightArtifacts(
  client: Client,
  config: BotConfig,
  flight: FlightRecord,
): Promise<void> {
  // Delete Briefing Thread first
  if (flight.briefingThreadId) {
    try {
      const thread = await client.channels.fetch(flight.briefingThreadId);
      if (thread && thread.isThread()) {
        await thread.delete('Flight completed');
      }
    } catch (err) {
      logger.warn('DiscordSync', `Skipped deleting thread ${flight.briefingThreadId}`, err);
    }
  }

  await Promise.all([
    safeDeleteMessage(client, config.channels.flightBoardId, flight.boardMsgId),
    safeDeleteMessage(client, config.channels.briefingId, flight.briefingMsgId),
    safeDeleteMessage(client, config.channels.reminderId, flight.reminderMsgId),
    safeDeleteMessage(client, config.channels.announcementId, flight.announcementMsgId),
    deleteOrCompleteScheduledEvent(client, config, flight),
  ]);
}

export function createBoardingPassAttachment(pngBuffer: Buffer): AttachmentBuilder {
  return new AttachmentBuilder(pngBuffer, { name: 'boarding-pass.png' });
}
