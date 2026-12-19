import {
  AttachmentBuilder,
  ContainerBuilder,
  FileBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
} from 'discord.js';
import type {
  AuditCategory,
  AuditDetailValue,
  AuditLogRecord,
  AuditMarkdownAttachment,
} from '../types/audit.js';
import type { ComponentsV2MessagePayload } from './careerComponents.js';

export const AUDIT_ACCENT_COLORS: Record<AuditCategory, number> = {
  FLIGHT: 0xd90429,
  BOOKING: 0x0ea5e9,
  CREW: 0xd4af37,
  CAREER: 0x6f0023,
};

const AUDIT_CATEGORY_BADGES: Record<AuditCategory, string> = {
  FLIGHT: '✈️',
  BOOKING: '🎫',
  CREW: '🧑‍✈️',
  CAREER: '📋',
};

function clampText(raw: string, maxChars: number): string {
  const normalized = raw.trim();
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, Math.max(0, maxChars - 1))}…`;
}

export function sanitizeAuditDetails(
  raw?: Record<string, AuditDetailValue | undefined>,
): Record<string, AuditDetailValue> {
  const clean: Record<string, AuditDetailValue> = {};
  if (!raw) return clean;

  for (const [key, val] of Object.entries(raw)) {
    if (val === undefined) {
      clean[key] = null;
    } else if (typeof val === 'string') {
      clean[key] = clampText(val, 500);
    } else {
      clean[key] = val;
    }
  }
  return clean;
}

export function buildAuditLogPayload(
  record: AuditLogRecord,
  markdownFile?: AuditMarkdownAttachment | null,
): ComponentsV2MessagePayload {
  const createdUnix = Math.floor((record.createdAt || Date.now()) / 1000);
  const badge = AUDIT_CATEGORY_BADGES[record.category];
  const actorText =
    record.actorId === 'SYSTEM'
      ? 'System Scheduler'
      : record.actorId
        ? `<@${record.actorId}> (\`${record.actorId}\`)`
        : 'N/A';

  const headerText = [
    `### ${badge} ${record.category} • \`${record.action}\``,
    `> ${clampText(record.summary, 600)}`,
  ].join('\n');

  const metaLines: string[] = [
    `**Log ID:** \`${record.logId}\`  •  **Time:** <t:${createdUnix}:F> (<t:${createdUnix}:R>)`,
    `**Actor:** ${actorText}`,
  ];
  if (record.targetUserId) {
    metaLines.push(`**Target User:** <@${record.targetUserId}> (\`${record.targetUserId}\`)`);
  }
  if (record.flightId) {
    metaLines.push(`**Flight ID:** \`${record.flightId}\``);
  }
  if (record.appId) {
    metaLines.push(`**Application ID:** \`${record.appId}\``);
  }
  const metaText = clampText(metaLines.join('\n'), 1000);

  const detailEntries = Object.entries(record.details).filter(
    ([, v]) => v !== null && v !== undefined && String(v).trim().length > 0,
  );
  const remainingBudget = Math.max(200, 3700 - headerText.length - metaText.length);
  const detailLines: string[] = [];
  let detailCharCount = 0;

  for (const [key, val] of detailEntries) {
    const line = `• **${key}:** ${clampText(String(val), 240)}`;
    if (detailCharCount + line.length + 1 > remainingBudget) {
      detailLines.push('• *(additional details truncated — see Firestore `audit_logs`)*');
      break;
    }
    detailLines.push(line);
    detailCharCount += line.length + 1;
  }

  const container = new ContainerBuilder()
    .setAccentColor(AUDIT_ACCENT_COLORS[record.category])
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(headerText))
    .addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
    )
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(metaText));

  if (detailLines.length > 0) {
    container
      .addSeparatorComponents(
        new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(clampText(detailLines.join('\n'), remainingBudget)),
      );
  }

  const payload: ComponentsV2MessagePayload = {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
  };

  if (markdownFile && markdownFile.content.trim().length > 0) {
    const safeName =
      markdownFile.filename.trim() || `application-${record.appId ?? record.logId}.md`;
    container
      .addSeparatorComponents(
        new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
      )
      .addFileComponents(new FileBuilder().setURL(`attachment://${safeName}`));
    payload.files = [
      new AttachmentBuilder(Buffer.from(markdownFile.content, 'utf8'), { name: safeName }),
    ];
  }

  return payload;
}
