import {
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Client,
  type GuildTextBasedChannel,
} from 'discord.js';
import type { Firestore } from 'firebase-admin/firestore';
import type { BotConfig } from '../config/env.js';
import { DEFAULT_DEPARTMENT_STATES } from '../config/careerQuestions.js';
import { buildCareerHubPayload } from '../templates/careerComponents.js';
import { saveCareerPanel } from '../services/careerService.js';
import { recordAuditLog } from '../services/auditService.js';
import { extractMemberRoleIds, hasAnyRole } from '../utils/permissions.js';
import { logger } from '../utils/logger.js';

export const careerSetupCommandData = new SlashCommandBuilder()
  .setName('careersetup')
  .setDescription('Post the Virgin Atlantic Careers Hub message using Components V2')
  .addChannelOption((opt) =>
    opt
      .setName('channel')
      .setDescription('Channel to send the Career Hub into (defaults to current channel)')
      .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
      .setRequired(false),
  );

export function hasCareerAdminAccess(
  interaction: ChatInputCommandInteraction,
  config: BotConfig,
): boolean {
  if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    return true;
  }
  const roles = extractMemberRoleIds(interaction.member);
  return hasAnyRole(roles, config.careers.adminRoleIds);
}

export async function handleCareerSetupCommand(
  interaction: ChatInputCommandInteraction,
  client: Client,
  db: Firestore,
  config: BotConfig,
): Promise<void> {
  if (!interaction.guildId) {
    await interaction.reply({
      content: '❌ `/careersetup` must be used inside a Discord server.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (!hasCareerAdminAccess(interaction, config)) {
    await interaction.reply({
      content: '❌ You do not have permission to configure the Careers Hub.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const chosen = interaction.options.getChannel('channel') ?? interaction.channel;
  if (!chosen || !('send' in chosen) || chosen.type === ChannelType.DM) {
    await interaction.reply({
      content: '❌ Please choose a valid server text channel.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const targetChannel = chosen as GuildTextBasedChannel;
  const payload = buildCareerHubPayload(DEFAULT_DEPARTMENT_STATES, config.careers);
  const sent = await targetChannel.send({
    flags: payload.flags,
    components: payload.components,
  });

  await saveCareerPanel(db, interaction.guildId, targetChannel.id, sent.id, {
    ...DEFAULT_DEPARTMENT_STATES,
  });

  void recordAuditLog(client, db, config, {
    category: 'CAREER',
    action: 'CAREER_PANEL_SETUP',
    guildId: interaction.guildId,
    actorId: interaction.user.id,
    summary: `Career Hub panel posted in <#${targetChannel.id}>`,
    details: {
      channelId: targetChannel.id,
      messageId: sent.id,
    },
  });

  logger.info('CareerSetup', `Posted Career Hub ${sent.id} in channel ${targetChannel.id}`);

  const reviewWarn = config.careers.reviewChannelId
    ? `• **Review Channel:** <#${config.careers.reviewChannelId}>`
    : '• ⚠️ `CHANNEL_CAREER_REVIEW_ID` is not set yet in `.env` — set it before reviewing submitted applications.';

  await interaction.editReply({
    content: [
      `✅ **Virgin Atlantic Career Hub posted in <#${targetChannel.id}>!**`,
      `• **Message ID:** \`${sent.id}\``,
      `• **Defaults:** Flight Deck, Cabin Crew, Ground Crew, Flight Operator, Media Team = **Open**; Human Resources & Public Relations = **Closed**.`,
      reviewWarn,
    ].join('\n'),
  });
}
