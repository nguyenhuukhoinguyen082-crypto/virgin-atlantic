import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { parseRoleIds } from '../utils/permissions.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const botEnvPath = path.resolve(__dirname, '../../.env');

dotenv.config();
if (!process.env.DISCORD_TOKEN && fs.existsSync(botEnvPath)) {
  dotenv.config({ path: botEnvPath });
}

export interface BotConfig {
  discord: {
    token: string;
    clientId: string;
    guildId: string;
  };
  firebase: {
    projectId: string;
    clientEmail: string;
    privateKey: string;
  };
  roles: {
    flightOps: string[];
    flightDeck: string[];
    cabinCrew: string[];
    groundCrew: string[];
    classUpper: string[];
    classPremium: string[];
    classEconomy: string[];
  };
  channels: {
    briefingId: string;
    flightBoardId: string;
    reminderId: string;
    announcementId: string;
    updatesId: string;
    logsId: string;
  };
  templateIds: {
    roleBriefingPingId: string;
    rolePassengerPingId: string;
    channelRulesId: string;
  };
}

function normalizePrivateKey(raw: string): string {
  const trimmed = raw.trim();
  const unwrapped =
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
      ? trimmed.slice(1, -1)
      : trimmed;
  return unwrapped.replace(/\\n/g, '\n');
}

export function loadBotConfig(env: NodeJS.ProcessEnv = process.env): BotConfig {
  const requiredKeys = [
    'DISCORD_TOKEN',
    'CLIENT_ID',
    'GUILD_ID',
    'FIREBASE_PROJECT_ID',
    'FIREBASE_CLIENT_EMAIL',
    'FIREBASE_PRIVATE_KEY',
    'FLIGHT_OPS_ROLE_IDS',
    'FLIGHT_DECK_ROLE_IDS',
    'CABIN_CREW_ROLE_IDS',
    'GROUND_CREW_ROLE_IDS',
    'CLASS_UPPER_ROLE_IDS',
    'CLASS_PREMIUM_ROLE_IDS',
    'CLASS_ECONOMY_ROLE_IDS',
    'CHANNEL_BRIEFING_ID',
    'CHANNEL_FLIGHT_BOARD_ID',
    'CHANNEL_REMINDER_ID',
    'CHANNEL_FLIGHT_ANNOUNCEMENT_ID',
    'CHANNEL_FLIGHT_UPDATES_ID',
    'CHANNEL_FLIGHT_LOGS_ID',
  ];

  const missing = requiredKeys.filter((k) => !env[k] || env[k]!.trim().length === 0);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  return {
    discord: {
      token: env.DISCORD_TOKEN!.trim(),
      clientId: env.CLIENT_ID!.trim(),
      guildId: env.GUILD_ID!.trim(),
    },
    firebase: {
      projectId: env.FIREBASE_PROJECT_ID!.trim(),
      clientEmail: env.FIREBASE_CLIENT_EMAIL!.trim(),
      privateKey: normalizePrivateKey(env.FIREBASE_PRIVATE_KEY!),
    },
    roles: {
      flightOps: parseRoleIds(env.FLIGHT_OPS_ROLE_IDS),
      flightDeck: parseRoleIds(env.FLIGHT_DECK_ROLE_IDS),
      cabinCrew: parseRoleIds(env.CABIN_CREW_ROLE_IDS),
      groundCrew: parseRoleIds(env.GROUND_CREW_ROLE_IDS),
      classUpper: parseRoleIds(env.CLASS_UPPER_ROLE_IDS),
      classPremium: parseRoleIds(env.CLASS_PREMIUM_ROLE_IDS),
      classEconomy: parseRoleIds(env.CLASS_ECONOMY_ROLE_IDS),
    },
    channels: {
      briefingId: env.CHANNEL_BRIEFING_ID!.trim(),
      flightBoardId: env.CHANNEL_FLIGHT_BOARD_ID!.trim(),
      reminderId: env.CHANNEL_REMINDER_ID!.trim(),
      announcementId: env.CHANNEL_FLIGHT_ANNOUNCEMENT_ID!.trim(),
      updatesId: env.CHANNEL_FLIGHT_UPDATES_ID!.trim(),
      logsId: env.CHANNEL_FLIGHT_LOGS_ID!.trim(),
    },
    templateIds: {
      roleBriefingPingId: (env.ROLE_BRIEFING_PING_ID || '1576376016715259964').trim(),
      rolePassengerPingId: (env.ROLE_PASSENGER_PING_ID || '1576376016689954960').trim(),
      channelRulesId: (env.CHANNEL_RULES_ID || '1576527551063658526').trim(),
    },
  };
}
