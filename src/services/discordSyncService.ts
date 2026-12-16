import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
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
  CabinClass,
  CrewRoleType,
  FlightStatus,
  type BookingRecord,
  type CrewRecord,
  type FlightRecord,
} from '../types/flight.js';
import { buildCustomId } from '../utils/customId.js';
import { logger } from '../utils/logger.js';
import {
  EVENT_VC_CHANNEL_ID,
  formatCabinClassName,
  formatCrewPanelHeader,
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
  status?: FlightStatus,
): ActionRowBuilder<ButtonBuilder>[] {
  let label = `Book Flight (${bookingCount} Booked)`;
  if (disabled) {
    if (status === FlightStatus.LINK_CLOSED) {
      label = `Booking Closed (${bookingCount} Booked)`;
    } else if (status === FlightStatus.CANCELLED) {
      label = `Flight Cancelled (${bookingCount} Booked)`;
    } else {
      label = `Booking Closed (${bookingCount} Booked)`;
    }
  }

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(buildCustomId('book', 'go', flightId))
      .setLabel(label)
      .setStyle(disabled ? ButtonStyle.Secondary : ButtonStyle.Success)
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
  const embed = new EmbedBuilder()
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

  if (flight.status === FlightStatus.CHECKIN_OPEN && flight.privateServerLink) {
    const closeTag = flight.linkCloseUnix ? ` — Closes <t:${flight.linkCloseUnix}:R>` : '';
    embed.addFields({
      name: '🟢 Check-In is OPEN Now!',
      value: `[Join Private Server](${flight.privateServerLink})${closeTag}`,
      inline: false,
    });
  }

  return embed;
}

export function buildHostDashboardEmbed(
  flight: FlightRecord,
  crew: readonly CrewRecord[],
  bookingsOrCount: readonly BookingRecord[] | number,
): EmbedBuilder {
  const fd = crew.filter((c) => c.roleType === CrewRoleType.FLIGHT_DECK);
  const cc = crew.filter((c) => c.roleType === CrewRoleType.CABIN_CREW);
  const gc = crew.filter((c) => c.roleType === CrewRoleType.GROUND_CREW);
  const backup = crew.filter((c) => c.roleType === CrewRoleType.BACKUP);

  const fmtMentions = (list: readonly CrewRecord[]): string =>
    list.length > 0 ? list.map((c) => `<@${c.userId}>`).join(', ') : 'None';

  let bookingCount = 0;
  let paxBreakdown = '';
  if (typeof bookingsOrCount === 'number') {
    bookingCount = bookingsOrCount;
    paxBreakdown = `**${bookingCount}** booked`;
  } else {
    bookingCount = bookingsOrCount.length;
    const upper = bookingsOrCount.filter((b) => b.cabinClass === CabinClass.UPPER).length;
    const prem = bookingsOrCount.filter((b) => b.cabinClass === CabinClass.PREMIUM).length;
    const econ = bookingsOrCount.filter((b) => b.cabinClass === CabinClass.ECONOMY).length;
    paxBreakdown = `**${bookingCount}** total (Upper: ${upper} • Prem: ${prem} • Econ: ${econ})`;
  }

  const colorMap: Record<FlightStatus, number> = {
    [FlightStatus.SCHEDULED]: 0xe10a0a,
    [FlightStatus.DELAYED]: 0xf59e0b,
    [FlightStatus.RESCHEDULED]: 0xf59e0b,
    [FlightStatus.CHECKIN_OPEN]: 0x10b981,
    [FlightStatus.LINK_CLOSED]: 0x6366f1,
    [FlightStatus.CANCELLED]: 0x6b7280,
    [FlightStatus.COMPLETED]: 0x4a0d4e,
  };

  const milestones = [
    `${flight.reminderSent ? '✅' : '⏳'} T-2h Reminder`,
    `${flight.staffPingSent ? '✅' : '⏳'} T-30m Staff Ping`,
    `${flight.announcementSent ? '✅' : '⏳'} T-0 Check-In`,
    `${flight.linkClosedSent ? '✅' : '⏳'} T+10m Link Close`,
  ].join('  |  ');

  const departureText =
    flight.status === FlightStatus.CHECKIN_OPEN && flight.linkCloseUnix
      ? `<t:${flight.departureUnix}:F> (<t:${flight.departureUnix}:R>)\nLink closes: <t:${flight.linkCloseUnix}:F> (<t:${flight.linkCloseUnix}:R>)`
      : `<t:${flight.departureUnix}:F> (<t:${flight.departureUnix}:R>)`;

  return new EmbedBuilder()
    .setColor(colorMap[flight.status] ?? 0xe10a0a)
    .setTitle(`Command Center — VS${flight.flightNumber} (${flight.depIata} → ${flight.arrIata})`)
    .addFields(
      { name: 'Status', value: `**${flight.status}**`, inline: true },
      { name: 'Callsign', value: flight.callsign, inline: true },
      { name: 'Aircraft', value: flight.aircraft, inline: true },
      { name: 'Departure & Check-In Window', value: departureText, inline: false },
      {
        name: 'Route, Island & Terminal',
        value: `${flight.depAirport} (${flight.depIata}) → ${flight.arrAirport} (${flight.arrIata})\n${flight.islandName} • Terminal ${flight.terminal} • Route: ${flight.inGameRoute}`,
        inline: false,
      },
      {
        name: 'Crew Roster',
        value: [
          `FD (${fd.length}/2): ${fmtMentions(fd)}`,
          `CC (${cc.length}/2): ${fmtMentions(cc)}`,
          `GC (${gc.length}/2): ${fmtMentions(gc)}`,
          `Backup (${backup.length}): ${fmtMentions(backup)}`,
        ].join('\n'),
        inline: false,
      },
      { name: 'Passengers', value: paxBreakdown, inline: true },
      {
        name: 'Private Server Link',
        value: flight.privateServerLink ? `[Configured](${flight.privateServerLink})` : '⚠️ Not Set',
        inline: true,
      },
      { name: 'Cabin Classes', value: flight.cabinClassLabel, inline: true },
      { name: 'Automated Timeline', value: milestones, inline: false },
    )
    .setFooter({ text: `Flight ID: ${flight.flightId} • Remarks: ${flight.remarks || 'None'}`.slice(0, 200) })
    .setTimestamp();
}

export function buildHostDashboardComponents(
  flightId: string,
  disabled: boolean = false,
): ActionRowBuilder<ButtonBuilder>[] {
  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(buildCustomId('host', 'ed', flightId))
      .setLabel('Edit Details')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(buildCustomId('host', 'lk', flightId))
      .setLabel('Set Server Link')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(buildCustomId('host', 'qt', flightId))
      .setLabel('Quick Time / Check-In')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
  );

  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(buildCustomId('host', 'mc', flightId))
      .setLabel('Manage Crew')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(buildCustomId('host', 'mp', flightId))
      .setLabel('Manage Passengers')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(buildCustomId('host', 'rf', flightId))
      .setLabel('Sync & Refresh')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
  );

  const row3 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(buildCustomId('host', 'dl', flightId))
      .setLabel('Delay / Reschedule')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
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

  return [row1, row2, row3];
}

export async function createGuildScheduledEvent(
  client: Client,
  config: BotConfig,
  flight: FlightRecord,
): Promise<{ eventId: string; eventLink: string } | null> {
  try {
    const guild = await client.guilds.fetch(config.discord.guildId);
    const vc = await guild.channels.fetch(EVENT_VC_CHANNEL_ID).catch(() => null);

    if (vc && vc.isVoiceBased()) {
      try {
        const voiceEvent = await guild.scheduledEvents.create({
          name: formatEventName(flight),
          scheduledStartTime: flight.departureUnix * 1000,
          scheduledEndTime: (flight.departureUnix + 7200) * 1000,
          privacyLevel: GuildScheduledEventPrivacyLevel.GuildOnly,
          entityType: GuildScheduledEventEntityType.Voice,
          channel: vc.id,
          description: renderEventDescription(flight),
        });
        return {
          eventId: voiceEvent.id,
          eventLink: voiceEvent.url,
        };
      } catch (voiceErr) {
        logger.warn('DiscordSync', `Voice scheduled event failed for ${flight.flightId}, falling back to External VC URL`, voiceErr);
      }
    }

    const event = await guild.scheduledEvents.create({
      name: formatEventName(flight),
      scheduledStartTime: flight.departureUnix * 1000,
      scheduledEndTime: (flight.departureUnix + 7200) * 1000,
      privacyLevel: GuildScheduledEventPrivacyLevel.GuildOnly,
      entityType: GuildScheduledEventEntityType.External,
      entityMetadata: {
        location: formatEventLocation(),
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

    const isExternal = event.entityType === GuildScheduledEventEntityType.External;

    await event.edit({
      name: formatEventName(flight),
      description: renderEventDescription(flight),
      ...(isExternal
        ? {
            entityMetadata: {
              location: formatEventLocation(),
            },
          }
        : {}),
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

  try {
    const msg = await channel.send({
      content: renderBriefingMessage(flight, crew, config.templateIds),
      components: buildCrewPanelComponents(flight.flightId, false),
    });
    briefingMsgId = msg.id;

    try {
      const thread = await msg.startThread({
        name: formatThreadName(flight),
        autoArchiveDuration: ThreadAutoArchiveDuration.ThreeDays,
      });
      briefingThreadId = thread.id;
    } catch (threadErr) {
      logger.error('DiscordSync', `Failed creating briefing thread for ${flight.flightId}`, threadErr);
    }
  } catch (err) {
    logger.error('DiscordSync', `Failed posting briefing message for ${flight.flightId}`, err);
  }

  return { briefingMsgId, briefingThreadId, crewPanelMsgId: null };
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

  const isTerminal =
    flight.status === FlightStatus.CANCELLED ||
    flight.status === FlightStatus.COMPLETED;

  try {
    const msg = await channel.messages.fetch(flight.briefingMsgId);
    await msg.edit({
      content: renderBriefingMessage(flight, crew, config.templateIds),
      components: buildCrewPanelComponents(flight.flightId, isTerminal),
    });
  } catch (err) {
    logger.warn('DiscordSync', `Failed editing briefing message ${flight.briefingMsgId}`, err);
  }
}

export async function syncBriefingThreadAndPanel(
  client: Client,
  flight: FlightRecord,
  disabled: boolean = false,
): Promise<void> {
  if (!flight.briefingThreadId) return;
  try {
    const thread = await client.channels.fetch(flight.briefingThreadId);
    if (!thread || !thread.isThread()) return;

    const targetName = formatThreadName(flight);
    if (thread.name !== targetName) {
      await thread.setName(targetName).catch(() => undefined);
    }

    // Legacy backwards-compatibility for flights created before buttons moved onto the briefing message
    if (flight.crewPanelMsgId) {
      const msg = await thread.messages.fetch(flight.crewPanelMsgId);
      await msg.edit({
        content: formatCrewPanelHeader(flight),
        components: buildCrewPanelComponents(flight.flightId, disabled),
      });
    }
  } catch (err) {
    logger.warn('DiscordSync', `Failed syncing briefing thread/panel for ${flight.flightId}`, err);
  }
}

export async function disableCrewPanel(
  client: Client,
  flight: FlightRecord,
  config?: BotConfig,
): Promise<void> {
  if (config && flight.briefingMsgId) {
    const channel = await fetchTextChannel(client, config.channels.briefingId);
    if (channel) {
      try {
        const msg = await channel.messages.fetch(flight.briefingMsgId);
        await msg.edit({
          components: buildCrewPanelComponents(flight.flightId, true),
        });
      } catch (err) {
        logger.warn('DiscordSync', `Failed disabling briefing buttons on ${flight.briefingMsgId}`, err);
      }
    }
  }
  await syncBriefingThreadAndPanel(client, flight, true);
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
      components: buildFlightBoardComponents(flight.flightId, bookingCount, false, flight.status),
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
  disabled?: boolean,
): Promise<void> {
  if (!flight.boardMsgId) return;
  const channel = await fetchTextChannel(client, config.channels.flightBoardId);
  if (!channel) return;

  const shouldDisable =
    disabled ??
    (flight.status === FlightStatus.LINK_CLOSED ||
      flight.status === FlightStatus.CANCELLED ||
      flight.status === FlightStatus.COMPLETED);

  try {
    const msg = await channel.messages.fetch(flight.boardMsgId);
    await msg.edit({
      content: renderFlightBoardMessage(flight, config.templateIds),
      components: buildFlightBoardComponents(
        flight.flightId,
        bookingCount,
        shouldDisable,
        flight.status,
      ),
    });
  } catch (err) {
    logger.warn('DiscordSync', `Failed syncing flight board ${flight.boardMsgId}`, err);
  }
}

export async function syncReminderMessage(
  client: Client,
  config: BotConfig,
  flight: FlightRecord,
): Promise<void> {
  if (!flight.reminderMsgId) return;
  const channel = await fetchTextChannel(client, config.channels.reminderId);
  if (!channel) return;

  try {
    const msg = await channel.messages.fetch(flight.reminderMsgId);
    await msg.edit({
      content: renderFlightReminderMessage(flight, config.templateIds),
    });
  } catch (err) {
    logger.warn('DiscordSync', `Failed editing reminder ${flight.reminderMsgId}`, err);
  }
}

export async function syncAnnouncementMessage(
  client: Client,
  config: BotConfig,
  flight: FlightRecord,
): Promise<void> {
  if (!flight.announcementMsgId) return;
  const channel = await fetchTextChannel(client, config.channels.announcementId);
  if (!channel) return;

  try {
    const msg = await channel.messages.fetch(flight.announcementMsgId);
    const linkClosed =
      flight.linkClosedSent || flight.status === FlightStatus.LINK_CLOSED;
    await msg.edit({
      content: renderFlightAnnouncementMessage(flight, linkClosed, config.templateIds),
    });
  } catch (err) {
    logger.warn('DiscordSync', `Failed editing announcement ${flight.announcementMsgId}`, err);
  }
}

export async function upsertHostDashboardDm(
  client: Client,
  flight: FlightRecord,
  crew: readonly CrewRecord[],
  bookingsOrCount: readonly BookingRecord[] | number,
  disabled: boolean = false,
): Promise<string | null> {
  try {
    const user = await client.users.fetch(flight.hostId);
    const embed = buildHostDashboardEmbed(flight, crew, bookingsOrCount);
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

export async function disableOldHostDashboardDm(
  client: Client,
  oldHostId: string,
  oldDmMsgId: string | null,
): Promise<void> {
  if (!oldDmMsgId) return;
  try {
    const user = await client.users.fetch(oldHostId);
    const dmChannel = await user.createDM();
    const existing = await dmChannel.messages.fetch(oldDmMsgId);
    await existing.edit({
      components: [],
      content: 'ℹ️ Host ownership for this flight has been transferred to another Flight Operations host.',
    });
  } catch {
    // Ignore if DM unavailable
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
): Promise<string | null> {
  const channel = await fetchTextChannel(client, config.channels.updatesId);
  if (!channel) return null;

  try {
    const msg = await channel.send({
      content: renderFlightUpdateMessage(flight, actionType, reason, newUnix),
    });
    return msg.id;
  } catch (err) {
    logger.error('DiscordSync', `Failed posting flight update for ${flight.flightId}`, err);
    return null;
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

export async function safeDeleteMessage(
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

export async function syncEverySurfaceForFlight(
  client: Client,
  config: BotConfig,
  flight: FlightRecord,
  crew: readonly CrewRecord[],
  bookings: readonly BookingRecord[],
  options: {
    deleteReminderMsgId?: string | null;
    deleteAnnouncementMsgId?: string | null;
  } = {},
): Promise<string | null> {
  const isTerminal =
    flight.status === FlightStatus.CANCELLED ||
    flight.status === FlightStatus.COMPLETED;

  await Promise.all([
    syncGuildScheduledEvent(client, config, flight),
    syncBriefingMessage(client, config, flight, crew),
    syncBriefingThreadAndPanel(client, flight, isTerminal),
    syncFlightBoard(client, config, flight, bookings.length),
    options.deleteReminderMsgId
      ? safeDeleteMessage(client, config.channels.reminderId, options.deleteReminderMsgId)
      : syncReminderMessage(client, config, flight),
    options.deleteAnnouncementMsgId
      ? safeDeleteMessage(client, config.channels.announcementId, options.deleteAnnouncementMsgId)
      : syncAnnouncementMessage(client, config, flight),
  ]);

  return upsertHostDashboardDm(client, flight, crew, bookings, isTerminal);
}

export async function cleanupCompletedFlightArtifacts(
  client: Client,
  config: BotConfig,
  flight: FlightRecord,
): Promise<void> {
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
