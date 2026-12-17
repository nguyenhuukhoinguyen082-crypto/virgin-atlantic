import { REST, Routes } from 'discord.js';
import type { BotConfig } from '../config/env.js';
import { flightCommandData } from './flight.js';
import { careerSetupCommandData } from './careersetup.js';
import { careerEditCommandData } from './careeredit.js';
import { logger } from '../utils/logger.js';

export async function registerGuildCommands(config: BotConfig): Promise<void> {
  const rest = new REST({ version: '10' }).setToken(config.discord.token);

  const commands = [
    flightCommandData.toJSON(),
    careerSetupCommandData.toJSON(),
    careerEditCommandData.toJSON(),
  ];

  logger.info(
    'Deploy',
    `Syncing ${commands.length} guild slash command(s) to guild ${config.discord.guildId}...`,
  );

  await rest.put(
    Routes.applicationGuildCommands(config.discord.clientId, config.discord.guildId),
    { body: commands },
  );

  logger.info('Deploy', 'Slash commands synced successfully.');
}
