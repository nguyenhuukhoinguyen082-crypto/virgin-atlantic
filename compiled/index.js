import { Client, Events, GatewayIntentBits, Partials } from 'discord.js';
import { loadBotConfig } from './config/env.js';
import { initFirebase } from './config/firebase.js';
import { routeInteraction } from './interactions/router.js';
import { handleCareerDmMessage } from './interactions/careerHandlers.js';
import { registerGuildCommands } from './commands/registerCommands.js';
import { startScheduler } from './services/schedulerService.js';
import { logger } from './utils/logger.js';
async function bootstrap() {
    const config = loadBotConfig();
    const db = initFirebase(config);
    logger.info('Bootstrap', `Connected Firebase project: ${config.firebase.projectId}`);
    if (!config.careers.reviewChannelId) {
        logger.warn('Bootstrap', 'CHANNEL_CAREER_REVIEW_ID is not configured in .env; submitted career applications cannot be posted to a review channel until set.');
    }
    if (!config.channels.auditLogsId) {
        logger.warn('Bootstrap', 'CHANNEL_AUDIT_LOGS_ID is not configured in .env; audit events will persist in Firestore audit_logs only until set.');
    }
    const client = new Client({
        intents: [
            GatewayIntentBits.Guilds,
            GatewayIntentBits.GuildMembers,
            GatewayIntentBits.GuildMessages,
            GatewayIntentBits.DirectMessages,
            GatewayIntentBits.MessageContent,
        ],
        partials: [Partials.Channel, Partials.Message],
    });
    let schedulerHandle = null;
    let shuttingDown = false;
    const shutdown = async (signal) => {
        if (shuttingDown)
            return;
        shuttingDown = true;
        logger.info('Shutdown', `Received ${signal}. Stopping scheduler and closing Discord client...`);
        try {
            schedulerHandle?.stop();
        }
        catch (err) {
            logger.warn('Shutdown', 'Error stopping scheduler', err);
        }
        try {
            await client.destroy();
        }
        catch (err) {
            logger.warn('Shutdown', 'Error destroying Discord client', err);
        }
        logger.info('Shutdown', 'Graceful shutdown complete.');
        process.exit(0);
    };
    process.on('SIGINT', () => void shutdown('SIGINT'));
    process.on('SIGTERM', () => void shutdown('SIGTERM'));
    process.on('unhandledRejection', (reason) => {
        logger.error('Process', 'Unhandled Promise Rejection', reason);
    });
    process.on('uncaughtException', (err) => {
        logger.error('Process', 'Uncaught Exception', err);
    });
    client.once(Events.ClientReady, (readyClient) => {
        logger.info('Discord', `Logged in as ${readyClient.user.tag}`);
        schedulerHandle = startScheduler(readyClient, db, config, 30_000);
        void registerGuildCommands(config).catch((err) => {
            logger.warn('Deploy', 'Startup slash command auto-sync failed (run `npm run deploy` to retry)', err);
        });
    });
    client.on(Events.InteractionCreate, (interaction) => {
        void routeInteraction(interaction, client, db, config);
    });
    client.on(Events.MessageCreate, (message) => {
        void handleCareerDmMessage(message, client, db, config);
    });
    await client.login(config.discord.token);
}
bootstrap().catch((err) => {
    logger.error('Bootstrap', 'Fatal startup error', err);
    process.exit(1);
});
