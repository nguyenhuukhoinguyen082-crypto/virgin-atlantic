import { MessageFlags } from 'discord.js';
import { parseCustomId } from '../utils/customId.js';
import { logger } from '../utils/logger.js';
import { handleFlightCommand } from '../commands/flight.js';
import { handleCareerSetupCommand } from '../commands/careersetup.js';
import { handleCareerEditCommand } from '../commands/careeredit.js';
import { handleCrewButton } from './crewHandlers.js';
import { handleBookingButton } from './bookingHandlers.js';
import { handleCareerButton, handleCareerModalSubmit, } from './careerHandlers.js';
import { handleHostButton, handleHostModalSubmit, handleHostSelectMenu, } from './hostHandlers.js';
export async function routeInteraction(interaction, client, db, config) {
    try {
        if (interaction.isChatInputCommand()) {
            if (interaction.commandName === 'flight') {
                await handleFlightCommand(interaction, client, db, config);
            }
            else if (interaction.commandName === 'careersetup') {
                await handleCareerSetupCommand(interaction, client, db, config);
            }
            else if (interaction.commandName === 'careeredit') {
                await handleCareerEditCommand(interaction, client, db, config);
            }
            return;
        }
        if (interaction.isButton()) {
            if (interaction.customId.startsWith('career_')) {
                await handleCareerButton(interaction, client, db, config);
                return;
            }
            const parsed = parseCustomId(interaction.customId);
            if (!parsed)
                return;
            if (parsed.prefix === 'crew') {
                await handleCrewButton(interaction, parsed.action, parsed.flightId, client, db, config);
            }
            else if (parsed.prefix === 'book') {
                await handleBookingButton(interaction, parsed.action, parsed.flightId, client, db, config);
            }
            else if (parsed.prefix === 'host') {
                await handleHostButton(interaction, parsed.action, parsed.flightId, client, db, config);
            }
            return;
        }
        if (interaction.isStringSelectMenu()) {
            const parsed = parseCustomId(interaction.customId);
            if (!parsed)
                return;
            if (parsed.prefix === 'host') {
                await handleHostSelectMenu(interaction, parsed.action, parsed.flightId, client, db, config);
            }
            return;
        }
        if (interaction.isModalSubmit()) {
            if (interaction.customId.startsWith('career_')) {
                await handleCareerModalSubmit(interaction, client, db, config);
                return;
            }
            const parsed = parseCustomId(interaction.customId);
            if (!parsed)
                return;
            if (parsed.prefix === 'host') {
                await handleHostModalSubmit(interaction, parsed.action, parsed.flightId, parsed.extra, client, db, config);
            }
        }
    }
    catch (err) {
        logger.error('Router', 'Unhandled interaction error', err);
        if (interaction.isRepliable()) {
            const msg = {
                content: '❌ An unexpected error occurred while processing that action. Please try again.',
                flags: MessageFlags.Ephemeral,
            };
            try {
                if (interaction.deferred || interaction.replied) {
                    await interaction.followUp(msg);
                }
                else {
                    await interaction.reply(msg);
                }
            }
            catch {
                // Ignore follow-up reply failure
            }
        }
    }
}
