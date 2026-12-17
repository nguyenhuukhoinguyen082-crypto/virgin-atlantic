import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  FileBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
} from 'discord.js';
import type { BotConfig } from '../config/env.js';
import { DEFAULT_DEPARTMENT_STATES, DEPARTMENTS } from '../config/careerQuestions.js';
import type { CareerApplicationRecord, DepartmentKey } from '../types/career.js';

export const HUB_ACCENT_COLOR = 14882871;
export const DM_ACCENT_COLOR = 14884387;
export const REVIEW_ACCEPTED_COLOR = 0x10b981;
export const REVIEW_DENIED_COLOR = 0xef4444;

export type ComponentsV2TopLevel =
  | ContainerBuilder
  | MediaGalleryBuilder
  | TextDisplayBuilder
  | SectionBuilder
  | SeparatorBuilder
  | FileBuilder
  | ActionRowBuilder<ButtonBuilder>;

export interface ComponentsV2MessagePayload {
  flags: typeof MessageFlags.IsComponentsV2;
  components: ComponentsV2TopLevel[];
  files?: AttachmentBuilder[];
}

function buildDepartmentSection(
  deptKey: DepartmentKey,
  isOpen: boolean,
): SectionBuilder {
  const def = DEPARTMENTS[deptKey];
  const button = new ButtonBuilder()
    .setCustomId(`career_apply:${deptKey}`)
    .setLabel(isOpen ? 'Apply' : 'Closed')
    .setStyle(isOpen ? ButtonStyle.Primary : ButtonStyle.Secondary)
    .setDisabled(!isOpen);

  return new SectionBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`${def.hubHeading}\n${def.hubDescription}`),
    )
    .setButtonAccessory(button);
}

function smallDivider(): SeparatorBuilder {
  return new SeparatorBuilder()
    .setDivider(true)
    .setSpacing(SeparatorSpacingSize.Small);
}

export function buildCareerHubPayload(
  departmentStates: Record<DepartmentKey, boolean> = DEFAULT_DEPARTMENT_STATES,
  media: Pick<BotConfig['careers'], 'bannerUrl' | 'footerUrl'>,
): ComponentsV2MessagePayload {
  const bannerGallery = new MediaGalleryBuilder().addItems(
    new MediaGalleryItemBuilder().setURL(media.bannerUrl),
  );

  const introContainer = new ContainerBuilder()
    .setAccentColor(HUB_ACCENT_COLOR)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent('### <:emoji_39:1578042777839739073> Careers'),
      new TextDisplayBuilder().setContent(
        'At Virgin Atlantic, we believe in teamwork, respect, and creating a welcoming environment for everyone. We encourage our staff to grow, support one another, and bring genuine passion to every journey to make each flight unforgettable.',
      ),
    );

  const footerGallery = new MediaGalleryBuilder().addItems(
    new MediaGalleryItemBuilder().setURL(media.footerUrl),
  );

  const flightStaffContainer = new ContainerBuilder()
    .setAccentColor(HUB_ACCENT_COLOR)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent('### <:icon:1576520612011184280>   Flight Staff'),
    )
    .addSectionComponents(buildDepartmentSection('flight_deck', departmentStates.flight_deck))
    .addSeparatorComponents(smallDivider())
    .addSectionComponents(buildDepartmentSection('cabin_crew', departmentStates.cabin_crew))
    .addSeparatorComponents(smallDivider())
    .addSectionComponents(buildDepartmentSection('ground_crew', departmentStates.ground_crew));

  const serverOpsContainer = new ContainerBuilder()
    .setAccentColor(HUB_ACCENT_COLOR)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent('### <:icon18:1576521162891202701> Server Operations'),
    )
    .addSectionComponents(
      buildDepartmentSection('flight_operator', departmentStates.flight_operator),
    )
    .addSeparatorComponents(smallDivider())
    .addSectionComponents(buildDepartmentSection('media_team', departmentStates.media_team))
    .addSeparatorComponents(smallDivider())
    .addSectionComponents(
      buildDepartmentSection('human_resources', departmentStates.human_resources),
    )
    .addSeparatorComponents(smallDivider())
    .addSectionComponents(
      buildDepartmentSection('public_relations', departmentStates.public_relations),
    );

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [
      bannerGallery,
      introContainer,
      footerGallery,
      flightStaffContainer,
      serverOpsContainer,
    ],
  };
}

export function buildAgreementDmPayload(
  app: Pick<CareerApplicationRecord, 'appId' | 'departmentName'>,
  totalQuestions: number,
  disableButtons: boolean = false,
): ComponentsV2MessagePayload {
  const applicationType = `${app.departmentName} Application`;
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`career_agree:${app.appId}`)
      .setLabel('Agree')
      .setStyle(ButtonStyle.Success)
      .setDisabled(disableButtons),
    new ButtonBuilder()
      .setCustomId(`career_disagree:${app.appId}`)
      .setLabel('Disagree')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disableButtons),
  );

  const container = new ContainerBuilder()
    .setAccentColor(DM_ACCENT_COLOR)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `## <:icon18:1576521162891202701>Application Agreements\n> Welcome to the ${applicationType}. This test consists of ${totalQuestions} written questions. Each question must be completed within 10 minutes. Please answer as detailed as possible, as it may require some effort. AI usage is prohibited in this application.`,
      ),
    )
    .addActionRowComponents(row);

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
  };
}

export function buildDisagreedDmPayload(
  app: Pick<CareerApplicationRecord, 'departmentName'>,
): ComponentsV2MessagePayload {
  const container = new ContainerBuilder()
    .setAccentColor(DM_ACCENT_COLOR)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `## <:icon19:1576521188908204122> Application Ended\n> You selected **Disagree**, so your **${app.departmentName} Application** has ended immediately and no questions will be asked.\n\n> You must click **Agree** to start the application. If you change your mind, you may reapply from the Careers channel at any time.`,
      ),
    );

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
  };
}

export function buildQuestionDmPayload(
  app: Pick<
    CareerApplicationRecord,
    'appId' | 'departmentName' | 'currentQuestionIndex' | 'questionExpiresAt'
  >,
  questionText: string,
  totalQuestions: number,
  disableCancel: boolean = false,
): ComponentsV2MessagePayload {
  const qNum = app.currentQuestionIndex + 1;
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`career_cancel:${app.appId}`)
      .setLabel('Cancel Application')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disableCancel),
  );

  const container = new ContainerBuilder()
    .setAccentColor(DM_ACCENT_COLOR)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `### <:icon18:1576521162891202701> ${app.departmentName} Application — Question ${qNum} / ${totalQuestions}`,
      ),
      new TextDisplayBuilder().setContent(`> **${questionText}**`),
      new TextDisplayBuilder().setContent(
        `⏱️ **Deadline:** Expires <t:${app.questionExpiresAt}:R>\n💬 Reply **below this message** with a regular DM message (not a modal) to submit your answer.`,
      ),
    )
    .addActionRowComponents(row);

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
  };
}

export function buildCancelledDmPayload(
  app: Pick<CareerApplicationRecord, 'departmentName'>,
): ComponentsV2MessagePayload {
  const container = new ContainerBuilder()
    .setAccentColor(DM_ACCENT_COLOR)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `## <:icon19:1576521188908204122> Application Cancelled\n> You cancelled your **${app.departmentName} Application**. You can start a new application from the Careers channel whenever you're ready.`,
      ),
    );

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
  };
}

export function buildExpiredDmPayload(
  app: Pick<CareerApplicationRecord, 'departmentName' | 'currentQuestionIndex'>,
): ComponentsV2MessagePayload {
  const qNum = app.currentQuestionIndex + 1;
  const container = new ContainerBuilder()
    .setAccentColor(DM_ACCENT_COLOR)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `## <:icon19:1576521188908204122> Application Expired\n> Your **${app.departmentName} Application** was automatically cancelled because the 10-minute timer for **Question ${qNum}** expired without a response.\n\n> Feel free to start a fresh application from the Careers channel whenever you are ready.`,
      ),
    );

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
  };
}

export function buildRecordedDmPayload(): ComponentsV2MessagePayload {
  const container = new ContainerBuilder()
    .setAccentColor(DM_ACCENT_COLOR)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        '## <:icon11:1576520978845143060> Application Recorded \n> Thank you for taking the time to apply for this position. We will review your application soon, and the results will be announced to you shortly. Application results will be communicated to you.\n\n> Please allow us at least 48-72 hours to review and grade your application. Thank you for your patience.',
      ),
    );

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
  };
}

export function buildAcceptedDmPayload(
  app: Pick<CareerApplicationRecord, 'userId' | 'departmentName'>,
  supportChannelId: string,
): ComponentsV2MessagePayload {
  const applicationType = `${app.departmentName} Application`;
  const container = new ContainerBuilder()
    .setAccentColor(DM_ACCENT_COLOR)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `## <:icon11:1576520978845143060> Application Accepted\n> Hello <@${app.userId}>. After review by the HR team, we are excited to let you know that your application has been accepted.\n\n<:icon21:1582838642152312933> Application Type: **${applicationType}**\n\n> Please head to the training program to begin your training. If you need any help, please contact the support team via <#${supportChannelId}>. Thanks for applying, and welcome to the team.`,
      ),
    );

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
  };
}

export function buildDeniedDmPayload(
  app: Pick<CareerApplicationRecord, 'userId' | 'departmentName'>,
  reason: string,
  supportChannelId: string,
): ComponentsV2MessagePayload {
  const applicationType = `${app.departmentName} Application`;
  const container = new ContainerBuilder()
    .setAccentColor(DM_ACCENT_COLOR)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `## <:icon19:1576521188908204122> Application Denied\n> Hello <@${app.userId}>. After consideration by the HR team, we regret to inform you that your application has been denied.\n\n<:icon21:1582838642152312933> Application Type: **${applicationType}**\n<:icon21:1582838642152312933> Reason: **${reason}**\n\n> You may reapply within 24 hours. If you need any help, please contact the support team via <#${supportChannelId}>. Thanks for your time and interest in the application.`,
      ),
    );

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
  };
}

export function buildReviewTranscript(app: CareerApplicationRecord): string {
  const submittedUnix = Math.floor((app.updatedAt || Date.now()) / 1000);
  const lines: string[] = [
    'VIRGIN ATLANTIC — STAFF APPLICATION TRANSCRIPT',
    '================================================',
    `Application ID : ${app.appId}`,
    `Department     : ${app.departmentName} Application`,
    `Applicant      : ${app.username} (${app.userId})`,
    `Submitted UTC  : ${new Date(submittedUnix * 1000).toISOString()}`,
    `Total Questions: ${app.answers.length}`,
    '================================================',
    '',
  ];

  for (const ans of app.answers) {
    lines.push(`Q${ans.questionNumber}. ${ans.question}`);
    lines.push(`Answer: ${ans.answer}`);
    lines.push('');
  }

  return lines.join('\n');
}

function splitTextPreservingAll(text: string, maxChunkChars: number): string[] {
  const normalized = text.trim();
  if (!normalized) return ['*(Empty response)*'];
  if (normalized.length <= maxChunkChars) return [normalized];

  const chunks: string[] = [];
  let cursor = 0;

  while (cursor < normalized.length) {
    let end = Math.min(cursor + maxChunkChars, normalized.length);
    if (end < normalized.length) {
      const lastNewline = normalized.lastIndexOf('\n', end);
      const lastSpace = normalized.lastIndexOf(' ', end);
      if (lastNewline > cursor + Math.floor(maxChunkChars * 0.5)) {
        end = lastNewline + 1;
      } else if (lastSpace > cursor + Math.floor(maxChunkChars * 0.5)) {
        end = lastSpace + 1;
      }
    }
    const slice = normalized.slice(cursor, end).trimEnd();
    if (slice.length > 0) {
      chunks.push(slice);
    }
    cursor = end;
    while (cursor < normalized.length && normalized[cursor] === '\n') {
      cursor++;
    }
  }

  return chunks.length > 0 ? chunks : ['*(Empty response)*'];
}

export function buildReviewQaMessagePayloads(
  app: CareerApplicationRecord,
): ComponentsV2MessagePayload[] {
  const total = app.answers.length;
  const payloads: ComponentsV2MessagePayload[] = [];

  for (const ans of app.answers) {
    const baseHeader = [
      `### 📋 ${app.departmentName} — Question ${ans.questionNumber} / ${total}`,
      `**Applicant:** <@${app.userId}> (\`${app.username}\` | \`${app.appId}\`)`,
      `**Question:** ${ans.question}`,
    ].join('\n');

    const safeBudget = Math.max(800, 3600 - baseHeader.length);
    const answerChunks = splitTextPreservingAll(ans.answer, safeBudget);

    answerChunks.forEach((chunk, idx) => {
      const partSuffix =
        answerChunks.length > 1 ? ` *(Part ${idx + 1}/${answerChunks.length})*` : '';
      const container = new ContainerBuilder()
        .setAccentColor(DM_ACCENT_COLOR)
        .addTextDisplayComponents(
          new TextDisplayBuilder().setContent(`${baseHeader}${partSuffix}`),
        )
        .addSeparatorComponents(smallDivider())
        .addTextDisplayComponents(
          new TextDisplayBuilder().setContent(`**Answer:**\n${chunk}`),
        );

      payloads.push({
        flags: MessageFlags.IsComponentsV2,
        components: [container],
      });
    });
  }

  return payloads;
}

export function buildReviewChannelPayload(
  app: CareerApplicationRecord,
  options: {
    roleNote?: string;
    includeFile?: boolean;
  } = {},
): ComponentsV2MessagePayload {
  const isDecided = app.status === 'ACCEPTED' || app.status === 'DENIED';
  const submittedUnix = Math.floor((app.updatedAt || Date.now()) / 1000);
  const fileName = `application-${app.appId}.txt`;

  const accentColor =
    app.status === 'ACCEPTED'
      ? REVIEW_ACCEPTED_COLOR
      : app.status === 'DENIED'
        ? REVIEW_DENIED_COLOR
        : DM_ACCENT_COLOR;

  const headerBlock = [
    `## <:icon18:1576521162891202701> Staff Application Review — ${app.departmentName}`,
    `**Applicant:** <@${app.userId}> (\`${app.username}\` | ID: \`${app.userId}\`)`,
    `**Application ID:** \`${app.appId}\`  •  **Submitted:** <t:${submittedUnix}:F> (<t:${submittedUnix}:R>)`,
  ].join('\n');

  const summaryNote =
    app.answers.length > 0
      ? `> **Full Responses:** All **${app.answers.length} Question & Answer** pairs are posted directly below as separate messages (zero truncation). A complete \`.txt\` transcript is also attached.`
      : '*(No answers recorded)*';

  const container = new ContainerBuilder()
    .setAccentColor(accentColor)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(headerBlock),
    )
    .addSeparatorComponents(smallDivider())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(summaryNote),
    );

  if (options.includeFile !== false) {
    container.addSeparatorComponents(smallDivider());
    container.addFileComponents(new FileBuilder().setURL(`attachment://${fileName}`));
  }

  if (isDecided) {
    const decisionUnix = Math.floor((app.reviewedAt ?? Date.now()) / 1000);
    const badge =
      app.status === 'ACCEPTED'
        ? '<:icon11:1576520978845143060> **ACCEPTED**'
        : '<:icon19:1576521188908204122> **DENIED**';
    const decisionLines = [
      `${badge} by <@${app.reviewedBy}> (<t:${decisionUnix}:F>)`,
      `**Reason:** ${app.reviewReason ?? 'No reason provided'}`,
    ];
    if (options.roleNote) {
      decisionLines.push(`**Role Assignment:** ${options.roleNote}`);
    }
    container.addSeparatorComponents(smallDivider());
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(decisionLines.join('\n')),
    );
  }

  const actionRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`career_review:accept:${app.appId}`)
      .setLabel('Accept')
      .setStyle(ButtonStyle.Success)
      .setDisabled(isDecided),
    new ButtonBuilder()
      .setCustomId(`career_review:deny:${app.appId}`)
      .setLabel('Deny')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(isDecided),
  );
  container.addActionRowComponents(actionRow);

  const payload: ComponentsV2MessagePayload = {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
  };

  if (options.includeFile !== false) {
    const transcript = buildReviewTranscript(app);
    payload.files = [
      new AttachmentBuilder(Buffer.from(transcript, 'utf8'), { name: fileName }),
    ];
  }

  return payload;
}
