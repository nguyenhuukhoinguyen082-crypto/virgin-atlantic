import {
  PermissionFlagsBits,
  ThreadAutoArchiveDuration,
  type Client,
  type GuildTextBasedChannel,
} from 'discord.js';
import type { BotConfig } from '../config/env.js';
import type { CareerApplicationRecord, CareerPanelRecord } from '../types/career.js';
import {
  buildCareerHubPayload,
  buildReviewChannelPayload,
  buildReviewThreadDecisionContent,
  buildReviewThreadStarterContent,
  formatReviewThreadName,
  type ComponentsV2MessagePayload,
} from '../templates/careerComponents.js';
import { logger } from '../utils/logger.js';

async function fetchGuildTextChannel(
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
    logger.warn('CareerSync', `Failed fetching channel ${channelId}`, err);
    return null;
  }
}

export async function sendComponentsV2Dm(
  client: Client,
  userId: string,
  payload: ComponentsV2MessagePayload,
): Promise<{ ok: true; messageId: string; dmChannelId: string } | { ok: false }> {
  try {
    const user = await client.users.fetch(userId);
    const msg = await user.send({
      flags: payload.flags,
      components: payload.components,
      ...(payload.files ? { files: payload.files } : {}),
    });
    return { ok: true, messageId: msg.id, dmChannelId: msg.channelId };
  } catch (err) {
    logger.warn('CareerSync', `Could not DM user ${userId} (DMs may be closed)`, err);
    return { ok: false };
  }
}

export async function editComponentsV2DmMessage(
  client: Client,
  userId: string,
  messageId: string | null,
  payload: ComponentsV2MessagePayload,
): Promise<void> {
  if (!messageId) return;
  try {
    const user = await client.users.fetch(userId);
    const dmChannel = await user.createDM();
    const msg = await dmChannel.messages.fetch(messageId);
    await msg.edit({
      flags: payload.flags,
      components: payload.components,
    });
  } catch (err) {
    logger.warn('CareerSync', `Failed editing DM message ${messageId} for ${userId}`, err);
  }
}

export async function syncCareerHubMessage(
  client: Client,
  config: BotConfig,
  panel: CareerPanelRecord,
): Promise<boolean> {
  const channel = await fetchGuildTextChannel(client, panel.channelId);
  if (!channel) return false;

  try {
    const msg = await channel.messages.fetch(panel.messageId);
    const payload = buildCareerHubPayload(panel.departments, config.careers);
    await msg.edit({
      flags: payload.flags,
      components: payload.components,
    });
    return true;
  } catch (err) {
    logger.warn('CareerSync', `Failed editing Career Hub message ${panel.messageId}`, err);
    return false;
  }
}

export async function postCareerReviewMessage(
  client: Client,
  config: BotConfig,
  app: CareerApplicationRecord,
): Promise<{ channelId: string; messageId: string; threadId: string | null } | null> {
  if (!config.careers.reviewChannelId) {
    logger.warn(
      'CareerSync',
      `CHANNEL_CAREER_REVIEW_ID is not configured; cannot post review for ${app.appId}`,
    );
    return null;
  }

  const channel = await fetchGuildTextChannel(client, config.careers.reviewChannelId);
  if (!channel) return null;

  try {
    const payload = buildReviewChannelPayload(app, { includeFile: true });
    const msg = await channel.send({
      flags: payload.flags,
      components: payload.components,
      ...(payload.files ? { files: payload.files } : {}),
    });

    let threadId: string | null = null;
    try {
      const thread = await msg.startThread({
        name: formatReviewThreadName(app.departmentName, app.username, app.appId),
        autoArchiveDuration: ThreadAutoArchiveDuration.OneWeek,
        reason: `HR discussion for ${app.departmentName} application (${app.appId})`,
      });
      threadId = thread.id;
      const roleIds = config.careers.reviewRoleIds.filter((id) => id.trim().length > 0);
      await thread.send({
        content: buildReviewThreadStarterContent(app, roleIds),
        allowedMentions: {
          roles: roleIds,
        },
      });
    } catch (threadErr) {
      logger.warn('CareerSync', `Failed creating HR discussion thread for ${app.appId}`, threadErr);
    }

    return { channelId: channel.id, messageId: msg.id, threadId };
  } catch (err) {
    logger.error('CareerSync', `Failed posting staff review for ${app.appId}`, err);
    return null;
  }
}

export async function updateCareerReviewMessage(
  client: Client,
  app: CareerApplicationRecord,
  roleNote?: string,
): Promise<void> {
  if (!app.reviewChannelId || !app.reviewMessageId) return;
  const channel = await fetchGuildTextChannel(client, app.reviewChannelId);
  if (channel) {
    try {
      const msg = await channel.messages.fetch(app.reviewMessageId);
      const payload = buildReviewChannelPayload(app, { roleNote, includeFile: true });
      await msg.edit({
        flags: payload.flags,
        components: payload.components,
        ...(payload.files ? { files: payload.files } : {}),
      });
    } catch (err) {
      logger.warn('CareerSync', `Failed updating review message ${app.reviewMessageId}`, err);
    }
  }

  if (app.reviewThreadId) {
    try {
      const fetched = await client.channels.fetch(app.reviewThreadId);
      if (fetched && fetched.isThread()) {
        if (fetched.archived) {
          await fetched.setArchived(false).catch(() => undefined);
        }
        await fetched.send({
          content: buildReviewThreadDecisionContent(app, roleNote),
          allowedMentions: { parse: [] },
        });
        await fetched.setLocked(true, `Application ${app.appId} ${app.status}`);
        await fetched.setArchived(true, `Application ${app.appId} ${app.status}`);
      }
    } catch (threadErr) {
      logger.warn(
        'CareerSync',
        `Failed posting decision / locking HR thread ${app.reviewThreadId} for ${app.appId}`,
        threadErr,
      );
    }
  }
}

export async function assignCareerRolesOnAcceptance(
  client: Client,
  config: BotConfig,
  app: CareerApplicationRecord,
): Promise<string> {
  const roleIds = config.careers.departmentRoleIds[app.departmentKey] ?? [];
  if (roleIds.length === 0) {
    return 'No auto-roles configured in `.env` for this department.';
  }

  try {
    const guild = await client.guilds.fetch(app.guildId);
    const me = guild.members.me ?? (await guild.members.fetchMe());
    if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) {
      return '⚠️ Bot lacks `Manage Roles` permission — please assign roles manually.';
    }

    const member = await guild.members.fetch(app.userId).catch(() => null);
    if (!member) {
      return '⚠️ Applicant is no longer in the Discord server — roles could not be assigned.';
    }

    const assigned: string[] = [];
    const failed: string[] = [];

    for (const roleId of roleIds) {
      try {
        const role = await guild.roles.fetch(roleId);
        if (!role) {
          failed.push(`${roleId} (not found)`);
          continue;
        }
        if (role.position >= me.roles.highest.position) {
          failed.push(`<@&${roleId}> (above bot highest role)`);
          continue;
        }
        await member.roles.add(role, `Accepted ${app.departmentName} application (${app.appId})`);
        assigned.push(`<@&${roleId}>`);
      } catch {
        failed.push(`<@&${roleId}> (failed)`);
      }
    }

    if (failed.length === 0) {
      return `Assigned ${assigned.join(', ')}`;
    }
    if (assigned.length === 0) {
      return `⚠️ Role assignment failed: ${failed.join(', ')}`;
    }
    return `Assigned ${assigned.join(', ')} (⚠️ skipped: ${failed.join(', ')})`;
  } catch (err) {
    logger.warn('CareerSync', `Failed role assignment for ${app.appId}`, err);
    return '⚠️ Role assignment encountered an unexpected error — please verify manually.';
  }
}
