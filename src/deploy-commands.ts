import { REST, Routes } from 'discord.js';
import { loadBotConfig } from './config/env.js';
import { flightCommandData } from './commands/flight.js';
import { careerSetupCommandData } from './commands/careersetup.js';
import { careerEditCommandData } from './commands/careeredit.js';
import { logger } from './utils/logger.js';

async function main(): Promise<void> {
  const config = loadBotConfig();
  const rest = new REST({ version: '10' }).setToken(config.discord.token);

  const commands = [
    flightCommandData.toJSON(),
    careerSetupCommandData.toJSON(),
    careerEditCommandData.toJSON(),
  ];
  logger.info('Deploy', `Deploying ${commands.length} guild slash command(s) to guild ${config.discord.guildId}...`);

  await rest.put(
    Routes.applicationGuildCommands(config.discord.clientId, config.discord.guildId),
    { body: commands },
  );

  logger.info('Deploy', 'Slash commands deployed successfully.');
}

main().catch((err) => {
  logger.error('Deploy', 'Failed to deploy slash commands', err);
  process.exit(1);
});
