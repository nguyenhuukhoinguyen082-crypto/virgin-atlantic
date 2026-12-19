import {
  MessageFlags,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Client,
} from 'discord.js';
import type { Firestore } from 'firebase-admin/firestore';
import type { BotConfig } from '../config/env.js';
import { getDepartment, isDepartmentKey } from '../config/careerQuestions.js';
import { setCareerDepartmentStatus } from '../services/careerService.js';
import { syncCareerHubMessage } from '../services/careerSyncService.js';
import { recordAuditLog } from '../services/auditService.js';
import { hasCareerAdminAccess } from './careersetup.js';
import { logger } from '../utils/logger.js';

export const careerEditCommandData = new SlashCommandBuilder()
  .setName('careeredit')
  .setDescription('Open or close a department application button on the Career Hub')
  .addStringOption((opt) =>
    opt
      .setName('department')
      .setDescription('Select the department to update')
      .setRequired(true)
      .addChoices(
        { name: 'Flight Deck', value: 'flight_deck' },
        { name: 'Cabin Crew', value: 'cabin_crew' },
        { name: 'Ground Crew', value: 'ground_crew' },
        { name: 'Flight Operator', value: 'flight_operator' },
        { name: 'Media Team', value: 'media_team' },
        { name: 'Human Resources', value: 'human_resources' },
        { name: 'Public Relations', value: 'public_relations' },
      ),
  )
  .addStringOption((opt) =>
    opt
      .setName('status')
      .setDescription('Open or close applications for this department')
      .setRequired(true)
      .addChoices(
        { name: 'Open', value: 'open' },
        { name: 'Closed', value: 'closed' },
      ),
  );

export async function handleCareerEditCommand(
  interaction: ChatInputCommandInteraction,
  client: Client,
  db: Firestore,
  config: BotConfig,
): Promise<void> {
  if (!interaction.guildId) {
    await interaction.reply({
      content: '❌ `/careeredit` must be used inside a Discord server.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (!hasCareerAdminAccess(interaction, config)) {
    await interaction.reply({
      content: '❌ You do not have permission to edit Career Hub applications.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const departmentRaw = interaction.options.getString('department', true);
  const statusRaw = interaction.options.getString('status', true);
  if (!isDepartmentKey(departmentRaw)) {
    await interaction.reply({
      content: '❌ Invalid department key.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const isOpen = statusRaw === 'open';
  const updatedPanel = await setCareerDepartmentStatus(
    db,
    interaction.guildId,
    departmentRaw,
    isOpen,
  );

  if (!updatedPanel) {
    await interaction.editReply({
      content: '❌ No Career Hub panel found in Firestore for this server. Run `/careersetup` first.',
    });
    return;
  }

  const synced = await syncCareerHubMessage(client, config, updatedPanel);
  const deptName = getDepartment(departmentRaw).name;

  void recordAuditLog(client, db, config, {
    category: 'CAREER',
    action: 'CAREER_DEPARTMENT_TOGGLED',
    guildId: interaction.guildId,
    actorId: interaction.user.id,
    summary: `Set ${deptName} applications to ${isOpen ? 'Open' : 'Closed'}`,
    details: {
      departmentKey: departmentRaw,
      departmentName: deptName,
      status: isOpen ? 'OPEN' : 'CLOSED',
      hubSynced: synced,
    },
  });

  logger.info('CareerEdit', `Set ${departmentRaw} => ${isOpen ? 'Open' : 'Closed'} (synced=${synced})`);

  if (!synced) {
    await interaction.editReply({
      content: `⚠️ Saved **${deptName}** as **${isOpen ? 'Open' : 'Closed'}** in Firestore, but could not edit the original Career Hub message (it may have been deleted). Run \`/careersetup\` to post a fresh panel.`,
    });
    return;
  }

  await interaction.editReply({
    content: `✅ Updated **${deptName}** on the Career Hub to **${isOpen ? 'Open (Apply)' : 'Closed'}**!`,
  });
}
