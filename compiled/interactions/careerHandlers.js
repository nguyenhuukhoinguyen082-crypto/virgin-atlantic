import { ActionRowBuilder, ChannelType, MessageFlags, ModalBuilder, PermissionFlagsBits, TextInputBuilder, TextInputStyle, } from 'discord.js';
import { getDepartment, isDepartmentKey } from '../config/careerQuestions.js';
import { agreeToCareerApplicationAtomic, cancelCareerApplicationAtomic, createCareerApplication, disagreeToCareerApplicationAtomic, evaluateApplicationEligibility, getActiveInProgressApplication, getCareerApplication, getCareerPanel, getUserCareerApplications, reviewCareerApplicationAtomic, submitCareerAnswerAtomic, updateCareerApplication, } from '../services/careerService.js';
import { assignCareerRolesOnAcceptance, editComponentsV2DmMessage, postCareerReviewMessage, sendComponentsV2Dm, updateCareerReviewMessage, } from '../services/careerSyncService.js';
import { buildAcceptedDmPayload, buildAgreementDmPayload, buildCancelledDmPayload, buildDeniedDmPayload, buildDisagreedDmPayload, buildExpiredDmPayload, buildQuestionDmPayload, buildRecordedDmPayload, } from '../templates/careerComponents.js';
import { buildCareerMarkdownAttachment, recordAuditLog, } from '../services/auditService.js';
import { extractMemberRoleIds, hasAnyRole } from '../utils/permissions.js';
import { logger } from '../utils/logger.js';
export function parseCareerCustomId(raw) {
    if (!raw || typeof raw !== 'string' || !raw.startsWith('career_')) {
        return null;
    }
    const parts = raw.split(':');
    const [prefix, arg1, arg2] = parts;
    if (parts.length === 2 && arg1) {
        if (prefix === 'career_apply' && isDepartmentKey(arg1)) {
            return { kind: 'apply', departmentKey: arg1 };
        }
        if (prefix === 'career_agree') {
            return { kind: 'agree', appId: arg1 };
        }
        if (prefix === 'career_disagree') {
            return { kind: 'disagree', appId: arg1 };
        }
        if (prefix === 'career_cancel') {
            return { kind: 'cancel', appId: arg1 };
        }
    }
    if (parts.length === 3 && (arg1 === 'accept' || arg1 === 'deny') && arg2) {
        if (prefix === 'career_review') {
            return { kind: 'review', decision: arg1, appId: arg2 };
        }
        if (prefix === 'career_review_modal') {
            return { kind: 'review_modal', decision: arg1, appId: arg2 };
        }
    }
    return null;
}
function hasCareerReviewerAccess(interaction, config) {
    if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
        return true;
    }
    const roles = extractMemberRoleIds(interaction.member);
    return (hasAnyRole(roles, config.careers.reviewRoleIds) ||
        hasAnyRole(roles, config.careers.adminRoleIds));
}
export async function handleCareerButton(interaction, client, db, config) {
    const parsed = parseCareerCustomId(interaction.customId);
    if (!parsed)
        return;
    // 1. Apply Button on Guild Career Hub
    if (parsed.kind === 'apply') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const guildId = interaction.guildId ?? config.discord.guildId;
        const panel = await getCareerPanel(db, guildId);
        const deptDef = getDepartment(parsed.departmentKey);
        const isOpen = panel ? Boolean(panel.departments?.[parsed.departmentKey]) : deptDef.defaultOpen;
        if (!isOpen) {
            await interaction.editReply({
                content: `❌ Applications for **${deptDef.name}** are currently **Closed**.`,
            });
            return;
        }
        const userApps = await getUserCareerApplications(db, interaction.user.id);
        const eligibility = evaluateApplicationEligibility(userApps, parsed.departmentKey);
        if (!eligibility.allowed) {
            if (eligibility.reason === 'ACTIVE_SESSION') {
                await interaction.editReply({
                    content: `⚠️ You already have an active **${eligibility.existingApp.departmentName}** application in your DMs. Please finish or cancel it before starting another.`,
                });
                return;
            }
            if (eligibility.reason === 'PENDING_REVIEW') {
                await interaction.editReply({
                    content: `ℹ️ You already have a **${deptDef.name}** application awaiting HR review. Please wait for our review team's response.`,
                });
                return;
            }
            await interaction.editReply({
                content: `⏳ Your previous **${deptDef.name}** application was recently denied. You can reapply <t:${eligibility.retryAtUnix}:R> (<t:${eligibility.retryAtUnix}:F>).`,
            });
            return;
        }
        const app = await createCareerApplication(db, interaction.user.id, interaction.user.username, guildId, parsed.departmentKey);
        const agreementPayload = buildAgreementDmPayload(app, deptDef.questions.length, false);
        const dmResult = await sendComponentsV2Dm(client, interaction.user.id, agreementPayload);
        if (!dmResult.ok) {
            await updateCareerApplication(db, app.appId, {
                status: 'EXPIRED',
                reviewReason: 'Applicant DMs closed when attempting to start application',
            });
            await interaction.editReply({
                content: '❌ I could not send you a DM! Please enable **Allow direct messages from server members** in your Discord privacy settings for this server, then click **Apply** again.',
            });
            return;
        }
        await updateCareerApplication(db, app.appId, {
            dmChannelId: dmResult.dmChannelId,
            lastQuestionMsgId: dmResult.messageId,
        });
        void recordAuditLog(client, db, config, {
            category: 'CAREER',
            action: 'CAREER_STARTED',
            guildId: app.guildId,
            actorId: interaction.user.id,
            targetUserId: interaction.user.id,
            appId: app.appId,
            summary: `Started ${deptDef.name} application (DM agreement sent)`,
            details: {
                departmentKey: app.departmentKey,
                departmentName: deptDef.name,
                username: interaction.user.username,
            },
        });
        await interaction.editReply({
            content: `📩 Check your Direct Messages! I have sent the **${deptDef.name} Application** agreement to get started.`,
        });
        return;
    }
    // 2. Disagree Button in DM
    if (parsed.kind === 'disagree') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const res = await disagreeToCareerApplicationAtomic(db, parsed.appId, interaction.user.id);
        if (res.status !== 'DECLINED' || !res.app) {
            await interaction.editReply({
                content: 'ℹ️ This application agreement is no longer active.',
            });
            return;
        }
        const totalQuestions = getDepartment(res.app.departmentKey).questions.length;
        await editComponentsV2DmMessage(client, interaction.user.id, interaction.message.id, buildAgreementDmPayload(res.app, totalQuestions, true));
        await sendComponentsV2Dm(client, interaction.user.id, buildDisagreedDmPayload(res.app));
        void recordAuditLog(client, db, config, {
            category: 'CAREER',
            action: 'CAREER_DISAGREED',
            guildId: res.app.guildId,
            actorId: interaction.user.id,
            targetUserId: interaction.user.id,
            appId: res.app.appId,
            summary: `Applicant declined agreement for ${res.app.departmentName}`,
            details: {
                departmentKey: res.app.departmentKey,
                departmentName: res.app.departmentName,
            },
        });
        await interaction.editReply({
            content: '🛑 Application stopped. You must click **Agree** to begin the application.',
        });
        return;
    }
    // 3. Agree Button in DM
    if (parsed.kind === 'agree') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const nowUnix = Math.floor(Date.now() / 1000);
        const res = await agreeToCareerApplicationAtomic(db, parsed.appId, interaction.user.id, nowUnix);
        if (res.status !== 'STARTED' || !res.app) {
            await interaction.editReply({
                content: 'ℹ️ This application agreement has already been processed or expired.',
            });
            return;
        }
        const questions = getDepartment(res.app.departmentKey).questions;
        await editComponentsV2DmMessage(client, interaction.user.id, interaction.message.id, buildAgreementDmPayload(res.app, questions.length, true));
        const q1Payload = buildQuestionDmPayload(res.app, questions[0], questions.length, false);
        const q1Send = await sendComponentsV2Dm(client, interaction.user.id, q1Payload);
        if (q1Send.ok) {
            await updateCareerApplication(db, res.app.appId, {
                dmChannelId: q1Send.dmChannelId,
                lastQuestionMsgId: q1Send.messageId,
            });
        }
        void recordAuditLog(client, db, config, {
            category: 'CAREER',
            action: 'CAREER_AGREED',
            guildId: res.app.guildId,
            actorId: interaction.user.id,
            targetUserId: interaction.user.id,
            appId: res.app.appId,
            summary: `Applicant accepted agreement for ${res.app.departmentName} (Question 1/${questions.length} sent)`,
            details: {
                departmentKey: res.app.departmentKey,
                departmentName: res.app.departmentName,
                totalQuestions: questions.length,
            },
        });
        await interaction.editReply({
            content: `✅ **${res.app.departmentName} Application** started! Reply to Question 1 in this DM within 10 minutes.`,
        });
        return;
    }
    // 4. Cancel Application Button on Question DM
    if (parsed.kind === 'cancel') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const res = await cancelCareerApplicationAtomic(db, parsed.appId, interaction.user.id);
        if (res.status !== 'CANCELLED' || !res.app) {
            await interaction.editReply({
                content: 'ℹ️ This application is no longer active.',
            });
            return;
        }
        const questions = getDepartment(res.app.departmentKey).questions;
        const qText = questions[res.app.currentQuestionIndex] ?? '';
        await editComponentsV2DmMessage(client, interaction.user.id, interaction.message.id, buildQuestionDmPayload(res.app, qText, questions.length, true));
        await sendComponentsV2Dm(client, interaction.user.id, buildCancelledDmPayload(res.app));
        void recordAuditLog(client, db, config, {
            category: 'CAREER',
            action: 'CAREER_CANCELLED',
            guildId: res.app.guildId,
            actorId: interaction.user.id,
            targetUserId: interaction.user.id,
            appId: res.app.appId,
            summary: `Applicant cancelled ${res.app.departmentName} application at Q${res.app.currentQuestionIndex + 1}`,
            details: {
                departmentKey: res.app.departmentKey,
                departmentName: res.app.departmentName,
                answeredCount: res.app.answers.length,
            },
            markdownFile: buildCareerMarkdownAttachment(res.app),
        });
        await interaction.editReply({
            content: '🛑 Your application has been cancelled.',
        });
        return;
    }
    // 5. Staff Review Accept / Deny Buttons (Open Reason Modal)
    if (parsed.kind === 'review') {
        if (!hasCareerReviewerAccess(interaction, config)) {
            await interaction.reply({
                content: '❌ You do not have permission to review career applications.',
                flags: MessageFlags.Ephemeral,
            });
            return;
        }
        const app = await getCareerApplication(db, parsed.appId);
        if (!app) {
            await interaction.reply({
                content: '❌ Application record not found in Firestore.',
                flags: MessageFlags.Ephemeral,
            });
            return;
        }
        if (app.status !== 'PENDING_REVIEW') {
            await interaction.reply({
                content: `ℹ️ This application has already been reviewed (**${app.status}**).`,
                flags: MessageFlags.Ephemeral,
            });
            return;
        }
        const actionWord = parsed.decision === 'accept' ? 'Accept' : 'Deny';
        const modal = new ModalBuilder()
            .setCustomId(`career_review_modal:${parsed.decision}:${parsed.appId}`)
            .setTitle(`${actionWord} — ${app.departmentName}`.slice(0, 45))
            .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder()
            .setCustomId('reason')
            .setLabel(`Why was this application ${actionWord.toLowerCase()}ed?`)
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(true)
            .setMinLength(3)
            .setMaxLength(1000)
            .setPlaceholder('Provide a clear, professional reason for the applicant and staff log...')));
        await interaction.showModal(modal);
    }
}
export async function handleCareerModalSubmit(interaction, client, db, config) {
    const parsed = parseCareerCustomId(interaction.customId);
    if (!parsed || parsed.kind !== 'review_modal')
        return;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (!hasCareerReviewerAccess(interaction, config)) {
        await interaction.editReply({
            content: '❌ You do not have permission to submit a career application review.',
        });
        return;
    }
    const reason = interaction.fields.getTextInputValue('reason').trim();
    const decisionStatus = parsed.decision === 'accept' ? 'ACCEPTED' : 'DENIED';
    const result = await reviewCareerApplicationAtomic(db, parsed.appId, interaction.user.id, decisionStatus, reason);
    if (result.status === 'NOT_FOUND' || !result.app) {
        await interaction.editReply({ content: '❌ Application not found.' });
        return;
    }
    if (result.status === 'ALREADY_REVIEWED') {
        await interaction.editReply({
            content: `ℹ️ This application was already reviewed (**${result.app.status}**) by <@${result.app.reviewedBy ?? 'staff'}>.`,
        });
        return;
    }
    const updatedApp = result.app;
    let roleNote;
    let dmPayload;
    if (decisionStatus === 'ACCEPTED') {
        roleNote = await assignCareerRolesOnAcceptance(client, config, updatedApp);
        dmPayload = buildAcceptedDmPayload(updatedApp, config.careers.supportChannelId);
    }
    else {
        dmPayload = buildDeniedDmPayload(updatedApp, reason, config.careers.supportChannelId);
    }
    await updateCareerReviewMessage(client, updatedApp, roleNote);
    const dmResult = await sendComponentsV2Dm(client, updatedApp.userId, dmPayload);
    void recordAuditLog(client, db, config, {
        category: 'CAREER',
        action: decisionStatus === 'ACCEPTED' ? 'CAREER_ACCEPTED' : 'CAREER_DENIED',
        guildId: updatedApp.guildId,
        actorId: interaction.user.id,
        targetUserId: updatedApp.userId,
        appId: updatedApp.appId,
        summary: `${decisionStatus} ${updatedApp.departmentName} application for ${updatedApp.username}`,
        details: {
            departmentKey: updatedApp.departmentKey,
            departmentName: updatedApp.departmentName,
            reason,
            roleNote: roleNote ?? null,
            dmDelivered: dmResult.ok,
            reviewThreadId: updatedApp.reviewThreadId ?? null,
        },
        markdownFile: buildCareerMarkdownAttachment(updatedApp),
    });
    logger.info('CareerReview', `${decisionStatus} ${updatedApp.appId} (${updatedApp.departmentKey}) by ${interaction.user.id}`);
    const dmNotice = dmResult.ok
        ? 'Applicant notified via DM.'
        : '⚠️ Applicant DMs are closed — could not send decision DM.';
    const roleSummary = roleNote ? `\n• **Roles:** ${roleNote}` : '';
    await interaction.editReply({
        content: `✅ Application **${decisionStatus}** for <@${updatedApp.userId}> (${updatedApp.departmentName}).\n• **Review Log:** Updated.\n• **DM Status:** ${dmNotice}${roleSummary}`,
    });
}
export async function handleCareerDmMessage(message, client, db, config) {
    if (message.author.bot || message.channel.type !== ChannelType.DM) {
        return;
    }
    const activeApp = await getActiveInProgressApplication(db, message.author.id);
    if (!activeApp) {
        return;
    }
    const contentParts = [];
    const text = message.content.trim();
    if (text.length > 0) {
        contentParts.push(text);
    }
    if (message.attachments.size > 0) {
        const attachmentLines = Array.from(message.attachments.values()).map((att) => `[Attachment: ${att.name ?? 'file'}](${att.url})`);
        contentParts.push(attachmentLines.join('\n'));
    }
    const answerText = contentParts.join('\n').trim();
    if (!answerText) {
        await message
            .reply('⚠️ Please reply with text or an attachment so your answer can be recorded.')
            .catch(() => undefined);
        return;
    }
    const nowUnix = Math.floor(Date.now() / 1000);
    const questions = getDepartment(activeApp.departmentKey).questions;
    const previousQuestionText = questions[activeApp.currentQuestionIndex] ?? '';
    const outcome = await submitCareerAnswerAtomic(db, activeApp.appId, message.author.id, answerText, nowUnix);
    if (outcome.outcome === 'INVALID_STATE') {
        return;
    }
    // Disable the Cancel Application button on the question just answered
    await editComponentsV2DmMessage(client, message.author.id, activeApp.lastQuestionMsgId, buildQuestionDmPayload(activeApp, previousQuestionText, questions.length, true));
    if (outcome.outcome === 'EXPIRED') {
        await sendComponentsV2Dm(client, message.author.id, buildExpiredDmPayload(outcome.app));
        void recordAuditLog(client, db, config, {
            category: 'CAREER',
            action: 'CAREER_EXPIRED',
            guildId: outcome.app.guildId,
            actorId: 'SYSTEM',
            targetUserId: outcome.app.userId,
            appId: outcome.app.appId,
            summary: `${outcome.app.departmentName} application expired at Q${outcome.app.currentQuestionIndex + 1}`,
            details: {
                departmentKey: outcome.app.departmentKey,
                departmentName: outcome.app.departmentName,
                answeredCount: outcome.app.answers.length,
            },
            markdownFile: buildCareerMarkdownAttachment(outcome.app),
        });
        return;
    }
    if (outcome.outcome === 'NEXT_QUESTION') {
        const nextQ = questions[outcome.app.currentQuestionIndex];
        const nextPayload = buildQuestionDmPayload(outcome.app, nextQ, questions.length, false);
        const sent = await sendComponentsV2Dm(client, message.author.id, nextPayload);
        if (sent.ok) {
            await updateCareerApplication(db, outcome.app.appId, {
                dmChannelId: sent.dmChannelId,
                lastQuestionMsgId: sent.messageId,
            });
        }
        return;
    }
    // All questions completed -> PENDING_REVIEW
    await sendComponentsV2Dm(client, message.author.id, buildRecordedDmPayload());
    const reviewPost = await postCareerReviewMessage(client, config, outcome.app);
    if (reviewPost) {
        await updateCareerApplication(db, outcome.app.appId, {
            reviewChannelId: reviewPost.channelId,
            reviewMessageId: reviewPost.messageId,
            reviewThreadId: reviewPost.threadId,
        });
    }
    void recordAuditLog(client, db, config, {
        category: 'CAREER',
        action: 'CAREER_SUBMITTED',
        guildId: outcome.app.guildId,
        actorId: outcome.app.userId,
        targetUserId: outcome.app.userId,
        appId: outcome.app.appId,
        summary: `Submitted completed ${outcome.app.departmentName} application (${outcome.app.answers.length} Q&As)`,
        details: {
            departmentKey: outcome.app.departmentKey,
            departmentName: outcome.app.departmentName,
            totalAnswers: outcome.app.answers.length,
            reviewMessageId: reviewPost?.messageId ?? null,
            reviewThreadId: reviewPost?.threadId ?? null,
        },
        markdownFile: buildCareerMarkdownAttachment(outcome.app),
    });
    logger.info('CareerApp', `Completed ${outcome.app.appId} (${outcome.app.departmentKey}) by ${message.author.id}`);
}
