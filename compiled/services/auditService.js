import { buildAuditLogPayload, sanitizeAuditDetails, } from '../templates/auditComponents.js';
import { buildReviewMarkdownTranscript } from '../templates/careerComponents.js';
import { logger } from '../utils/logger.js';
const AUDIT_LOGS_COLLECTION = 'audit_logs';
export function buildCareerMarkdownAttachment(app) {
    if (!app.answers || app.answers.length === 0) {
        return null;
    }
    return {
        filename: `application-${app.appId}.md`,
        content: buildReviewMarkdownTranscript(app),
    };
}
export function buildAuditLogRecord(logId, guildId, input, channelMsgId = null, createdAt = Date.now()) {
    return {
        logId,
        category: input.category,
        action: input.action,
        guildId: input.guildId ?? guildId,
        actorId: input.actorId ?? null,
        targetUserId: input.targetUserId ?? null,
        flightId: input.flightId ?? null,
        appId: input.appId ?? null,
        summary: input.summary,
        details: sanitizeAuditDetails(input.details),
        channelMsgId,
        createdAt,
    };
}
async function fetchAuditChannel(client, channelId) {
    try {
        const ch = await client.channels.fetch(channelId);
        if (ch && ch.isTextBased() && !ch.isDMBased()) {
            return ch;
        }
        return null;
    }
    catch (err) {
        logger.warn('AuditLog', `Failed fetching audit channel ${channelId}`, err);
        return null;
    }
}
export async function recordAuditLog(client, db, config, input) {
    try {
        const docRef = db.collection(AUDIT_LOGS_COLLECTION).doc();
        const record = buildAuditLogRecord(docRef.id, config.discord.guildId, input);
        if (config.channels.auditLogsId) {
            try {
                const channel = await fetchAuditChannel(client, config.channels.auditLogsId);
                if (channel) {
                    const payload = buildAuditLogPayload(record, input.markdownFile);
                    const sent = await channel.send({
                        flags: payload.flags,
                        components: payload.components,
                        ...(payload.files ? { files: payload.files } : {}),
                        allowedMentions: { parse: [] },
                    });
                    record.channelMsgId = sent.id;
                }
            }
            catch (discordErr) {
                logger.warn('AuditLog', `Failed posting Discord audit card for ${record.action} (${record.logId})`, discordErr);
            }
        }
        await docRef.set(record);
        return record;
    }
    catch (err) {
        logger.warn('AuditLog', `Failed persisting audit log ${input.action}`, err);
        return null;
    }
}
