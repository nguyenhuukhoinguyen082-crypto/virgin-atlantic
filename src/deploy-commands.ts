import { loadBotConfig } from './config/env.js';
import { registerGuildCommands } from './commands/registerCommands.js';
import { logger } from './utils/logger.js';

async function main(): Promise<void> {
  const config = loadBotConfig();
  await registerGuildCommands(config);
}

main().catch((err) => {
  logger.error('Deploy', 'Failed to deploy slash commands', err);
  process.exit(1);
});
