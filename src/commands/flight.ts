import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Client,
} from 'discord.js';
import type { Firestore } from 'firebase-admin/firestore';
import type { BotConfig } from '../config/env.js';
import {
  extractMemberRoleIds,
  hasAnyRole,
  resolveCabinClassPreset,
} from '../utils/permissions.js';
import {
  isValidHttpUrl,
  normalizeFlightNumber,
  normalizeIata,
  parseFlexibleTimeInput,
  validateDepartureUnix,
} from '../templates/messages.js';
import { createFlight, updateFlight } from '../services/flightService.js';
import {
  createGuildScheduledEvent,
  postBriefingAndThread,
  postFlightBoard,
  upsertHostDashboardDm,
} from '../services/discordSyncService.js';
import { recordAuditLog } from '../services/auditService.js';
import { logger } from '../utils/logger.js';

export const flightCommandData = new SlashCommandBuilder()
  .setName('flight')
  .setDescription('Host and publish a new Virgin Atlantic flight lifecycle')
  .addStringOption((opt) =>
    opt
      .setName('flight_number')
      .setDescription('Flight number (e.g., 45 or VS45)')
      .setRequired(true),
  )
  .addStringOption((opt) =>
    opt
      .setName('callsign')
      .setDescription('ATC callsign (e.g., VIR45)')
      .setRequired(true),
  )
  .addStringOption((opt) =>
    opt
      .setName('aircraft')
      .setDescription('Aircraft type (e.g., Airbus A350-1000)')
      .setRequired(true),
  )
  .addStringOption((opt) =>
    opt
      .setName('departure_unix')
      .setDescription('Departure time as <t:1750020000:F> or Unix seconds (minimum 4h ahead)')
      .setRequired(true),
  )
  .addStringOption((opt) =>
    opt
      .setName('dep_iata')
      .setDescription('Departure IATA code (e.g., LHR)')
      .setMinLength(3)
      .setMaxLength(4)
      .setRequired(true),
  )
  .addStringOption((opt) =>
    opt
      .setName('dep_airport')
      .setDescription('Departure airport full name (e.g., London Heathrow Airport)')
      .setRequired(true),
  )
  .addStringOption((opt) =>
    opt
      .setName('dep_city')
      .setDescription('Departure city (e.g., London)')
      .setRequired(true),
  )
  .addStringOption((opt) =>
    opt
      .setName('dep_country')
      .setDescription('Departure country (e.g., United Kingdom)')
      .setRequired(true),
  )
  .addStringOption((opt) =>
    opt
      .setName('arr_iata')
      .setDescription('Arrival IATA code (e.g., JFK)')
      .setMinLength(3)
      .setMaxLength(4)
      .setRequired(true),
  )
  .addStringOption((opt) =>
    opt
      .setName('arr_airport')
      .setDescription('Arrival airport full name (e.g., John F. Kennedy International)')
      .setRequired(true),
  )
  .addStringOption((opt) =>
    opt
      .setName('arr_city')
      .setDescription('Arrival city (e.g., New York)')
      .setRequired(true),
  )
  .addStringOption((opt) =>
    opt
      .setName('arr_country')
      .setDescription('Arrival country (e.g., United States)')
      .setRequired(true),
  )
  .addStringOption((opt) =>
    opt
      .setName('island_name')
      .setDescription('In-game island / airport map name')
      .setRequired(true),
  )
  .addStringOption((opt) =>
    opt
      .setName('in_game_route')
      .setDescription('In-game route description')
      .setRequired(true),
  )
  .addStringOption((opt) =>
    opt
      .setName('terminal')
      .setDescription('Departure terminal (e.g., T3)')
      .setRequired(true),
  )
  .addStringOption((opt) =>
    opt
      .setName('cabin_class')
      .setDescription('Select available passenger cabin classes for this flight')
      .setRequired(true)
      .addChoices(
        { name: 'All Classes (Upper Class / Premium / Economy)', value: 'ALL' },
        { name: 'Upper Class & Premium', value: 'UPPER_PREMIUM' },
        { name: 'Upper Class', value: 'UPPER' },
        { name: 'Premium', value: 'PREMIUM' },
        { name: 'Economy', value: 'ECONOMY' },
      ),
  )
  .addStringOption((opt) =>
    opt
      .setName('in_flight_amenities')
      .setDescription('In-flight amenities shown on the Scheduled Event')
      .setRequired(true),
  )
  .addStringOption((opt) =>
    opt
      .setName('remarks')
      .setDescription('Operational remarks (defaults to None)')
      .setRequired(false),
  )
  .addStringOption((opt) =>
    opt
      .setName('private_server_link')
      .setDescription('Private server URL (can also be set later via Host DM Dashboard)')
      .setRequired(false),
  )
  .addUserOption((opt) =>
    opt
      .setName('host')
      .setDescription('Flight host (defaults to you)')
      .setRequired(false),
  );

export async function handleFlightCommand(
  interaction: ChatInputCommandInteraction,
  client: Client,
  db: Firestore,
  config: BotConfig,
): Promise<void> {
  const roleIds = extractMemberRoleIds(interaction.member);
  if (!hasAnyRole(roleIds, config.roles.flightOps)) {
    await interaction.reply({
      content: '❌ You do not have a Flight Operations role authorized to host flights.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const nowUnix = Math.floor(Date.now() / 1000);
  const departureRaw = interaction.options.getString('departure_unix', true);
  const parsedTime = parseFlexibleTimeInput(departureRaw, nowUnix);
  if (parsedTime.unix === null) {
    await interaction.reply({
      content: `❌ ${parsedTime.error}`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const departureUnix = parsedTime.unix;
  const timeValidation = validateDepartureUnix(departureUnix, nowUnix, true);
  if (!timeValidation.valid) {
    await interaction.reply({
      content: `❌ ${timeValidation.reason}`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const privateServerLinkRaw = interaction.options.getString('private_server_link')?.trim() || null;
  if (privateServerLinkRaw && !isValidHttpUrl(privateServerLinkRaw)) {
    await interaction.reply({
      content: '❌ `private_server_link` must be a valid `http://` or `https://` URL.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const flightNumber = normalizeFlightNumber(interaction.options.getString('flight_number', true));
  const callsign = interaction.options.getString('callsign', true).trim().toUpperCase();
  const aircraft = interaction.options.getString('aircraft', true).trim();
  const depIata = normalizeIata(interaction.options.getString('dep_iata', true));
  const depAirport = interaction.options.getString('dep_airport', true).trim();
  const depCity = interaction.options.getString('dep_city', true).trim();
  const depCountry = interaction.options.getString('dep_country', true).trim();
  const arrIata = normalizeIata(interaction.options.getString('arr_iata', true));
  const arrAirport = interaction.options.getString('arr_airport', true).trim();
  const arrCity = interaction.options.getString('arr_city', true).trim();
  const arrCountry = interaction.options.getString('arr_country', true).trim();
  const islandName = interaction.options.getString('island_name', true).trim();
  const inGameRoute = interaction.options.getString('in_game_route', true).trim();
  const terminal = interaction.options.getString('terminal', true).trim();
  const cabinPreset = resolveCabinClassPreset(interaction.options.getString('cabin_class', true));
  const inFlightAmenities = interaction.options.getString('in_flight_amenities', true).trim();
  const remarks = interaction.options.getString('remarks')?.trim() || 'None';
  const hostUser = interaction.options.getUser('host') ?? interaction.user;

  let flight = await createFlight(db, {
    flightNumber,
    callsign,
    hostId: hostUser.id,
    aircraft,
    departureUnix,
    depIata,
    depAirport,
    depCity,
    depCountry,
    arrIata,
    arrAirport,
    arrCity,
    arrCountry,
    islandName,
    inGameRoute,
    terminal,
    cabinClassLabel: cabinPreset.label,
    allowedClasses: cabinPreset.allowedClasses,
    inFlightAmenities,
    remarks,
    privateServerLink: privateServerLinkRaw,
  });

  // 1. Create Guild Scheduled Event
  const eventResult = await createGuildScheduledEvent(client, config, flight);
  if (eventResult) {
    flight =
      (await updateFlight(db, flight.flightId, {
        eventId: eventResult.eventId,
        eventLink: eventResult.eventLink,
      })) ?? flight;
  }

  // 2. Post Briefing + Create Thread + Post Crew Claim Panel
  const briefingResult = await postBriefingAndThread(client, config, flight, []);
  flight =
    (await updateFlight(db, flight.flightId, {
      briefingMsgId: briefingResult.briefingMsgId,
      briefingThreadId: briefingResult.briefingThreadId,
      crewPanelMsgId: briefingResult.crewPanelMsgId,
    })) ?? flight;

  // 3. Post Flight Board
  const boardMsgId = await postFlightBoard(client, config, flight, 0);
  if (boardMsgId) {
    flight = (await updateFlight(db, flight.flightId, { boardMsgId })) ?? flight;
  }

  // 4. Send Host DM Dashboard
  const hostDmMsgId = await upsertHostDashboardDm(client, flight, [], 0, false);
  if (hostDmMsgId) {
    flight = (await updateFlight(db, flight.flightId, { hostDmMsgId })) ?? flight;
  }

  void recordAuditLog(client, db, config, {
    category: 'FLIGHT',
    action: 'FLIGHT_CREATED',
    guildId: interaction.guildId ?? config.discord.guildId,
    actorId: interaction.user.id,
    targetUserId: flight.hostId !== interaction.user.id ? flight.hostId : null,
    flightId: flight.flightId,
    summary: `Created Flight VS${flight.flightNumber} (${flight.depIata} -> ${flight.arrIata})`,
    details: {
      flightNumber: `VS${flight.flightNumber}`,
      callsign: flight.callsign,
      aircraft: flight.aircraft,
      route: `${flight.depIata} -> ${flight.arrIata}`,
      departureUnix: flight.departureUnix,
      cabinClasses: flight.cabinClassLabel,
      hostId: flight.hostId,
    },
  });

  logger.info('FlightCommand', `Created flight VS${flight.flightNumber} (${flight.flightId}) by ${interaction.user.id}`);

  const dmStatus = hostDmMsgId
    ? `Host DM Dashboard sent to <@${flight.hostId}>.`
    : `⚠️ Could not DM <@${flight.hostId}> (DMs may be disabled). Please enable server DMs to receive the Host Dashboard.`;

  await interaction.editReply({
    content: [
      `✅ **Flight VS${flight.flightNumber} (${flight.depIata} → ${flight.arrIata}) published!**`,
      `• **Flight ID:** \`${flight.flightId}\``,
      `• **Departure:** <t:${flight.departureUnix}:F> (<t:${flight.departureUnix}:R>)`,
      `• **Scheduled Event:** ${flight.eventLink ?? 'Failed to create (check bot Manage Events permission)'}`,
      `• ${dmStatus}`,
    ].join('\n'),
  });
}
