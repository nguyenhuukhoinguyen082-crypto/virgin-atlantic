import test from 'node:test';
import assert from 'node:assert/strict';
import { ButtonStyle, MessageFlags } from 'discord.js';
import {
  DEFAULT_CAREER_BANNER_URL,
  DEFAULT_CAREER_FOOTER_URL,
} from '../config/env.js';
import {
  DEFAULT_DEPARTMENT_STATES,
  DEPARTMENT_KEYS,
  DEPARTMENTS,
} from '../config/careerQuestions.js';
import {
  buildAcceptedDmPayload,
  buildAgreementDmPayload,
  buildCareerHubPayload,
  buildDeniedDmPayload,
  buildQuestionDmPayload,
  buildRecordedDmPayload,
  buildReviewChannelPayload,
  buildReviewMarkdownTranscript,
  buildReviewThreadDecisionContent,
  buildReviewThreadStarterContent,
  formatReviewThreadName,
} from '../templates/careerComponents.js';
import {
  DENIAL_COOLDOWN_MS,
  evaluateApplicationEligibility,
} from '../services/careerService.js';
import { shouldExpireCareerApp } from '../services/schedulerService.js';
import { parseCareerCustomId } from '../interactions/careerHandlers.js';
import type { CareerApplicationRecord, DepartmentKey } from '../types/career.js';

function makeApp(overrides: Partial<CareerApplicationRecord> = {}): CareerApplicationRecord {
  return {
    appId: 'app_1234567890abcdef',
    userId: '500001',
    username: 'aviator_va',
    guildId: '1576376016270655631',
    departmentKey: 'flight_deck',
    departmentName: 'Flight Deck',
    status: 'AWAITING_AGREEMENT',
    currentQuestionIndex: 0,
    questionStartedAt: 1750000000,
    questionExpiresAt: 1750000600,
    answers: [],
    dmChannelId: 'dm1',
    lastQuestionMsgId: 'msg1',
    reviewChannelId: 'rev1',
    reviewMessageId: 'revmsg1',
    reviewThreadId: null,
    reviewedBy: null,
    reviewReason: null,
    reviewedAt: null,
    createdAt: 1750000000000,
    updatedAt: 1750000000000,
    ...overrides,
  };
}

function collectTextDisplayChars(node: unknown): number {
  if (!node || typeof node !== 'object') return 0;
  if (Array.isArray(node)) {
    return node.reduce((sum, item) => sum + collectTextDisplayChars(item), 0);
  }
  const obj = node as Record<string, unknown>;
  let total = 0;
  if (obj.type === 10 && typeof obj.content === 'string') {
    total += obj.content.length;
  }
  if (Array.isArray(obj.components)) {
    total += collectTextDisplayChars(obj.components);
  }
  return total;
}

function collectButtons(node: unknown): Array<Record<string, unknown>> {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) {
    return node.flatMap((item) => collectButtons(item));
  }
  const obj = node as Record<string, unknown>;
  const out: Array<Record<string, unknown>> = [];
  if (obj.type === 2) {
    out.push(obj);
  }
  if (obj.accessory) {
    out.push(...collectButtons(obj.accessory));
  }
  if (Array.isArray(obj.components)) {
    out.push(...collectButtons(obj.components));
  }
  return out;
}

test('C-AC1: all 7 department question sets match exact required counts', () => {
  const expectedCounts: Record<DepartmentKey, number> = {
    flight_deck: 14,
    ground_crew: 13,
    cabin_crew: 12,
    flight_operator: 15,
    human_resources: 14,
    public_relations: 14,
    media_team: 12,
  };

  assert.equal(DEPARTMENT_KEYS.length, 7);
  for (const key of DEPARTMENT_KEYS) {
    const def = DEPARTMENTS[key];
    assert.equal(def.questions.length, expectedCounts[key], `${key} question count mismatch`);
    for (const q of def.questions) {
      assert.ok(q.trim().length > 5);
    }
  }

  for (const key of ['media_team', 'human_resources', 'public_relations'] as const) {
    for (const q of DEPARTMENTS[key].questions) {
      assert.equal(q.toLowerCase().includes('realistic'), false, `${key} should not contain flight-realism question`);
    }
  }

  assert.ok(DEPARTMENTS.flight_operator.questions[12].endsWith('realistic and not ruined?'));
  assert.ok(DEPARTMENTS.cabin_crew.questions[7].includes('cruising altitude'));
  assert.ok(DEPARTMENTS.cabin_crew.questions[8].includes('another passenger suddenly'));
  assert.ok(DEPARTMENTS.media_team.questions[11].endsWith('(Google Drive, Canva, YouTube, etc.).'));
});

test('C-AC2: Components V2 Career Hub has zero URLs, reflects Open/Closed toggles, and stays under 4000 chars', () => {
  const hubPayload = buildCareerHubPayload(
    { ...DEFAULT_DEPARTMENT_STATES, human_resources: true, flight_deck: false },
    { bannerUrl: DEFAULT_CAREER_BANNER_URL, footerUrl: DEFAULT_CAREER_FOOTER_URL },
  );

  assert.equal(hubPayload.flags, MessageFlags.IsComponentsV2);
  assert.equal('content' in hubPayload, false);
  assert.equal('embeds' in hubPayload, false);

  const json = hubPayload.components.map((c) => c.toJSON());
  const buttons = collectButtons(json);
  assert.equal(buttons.length, 7);

  for (const btn of buttons) {
    assert.equal('url' in btn, false, 'Career Hub buttons must not contain url property');
    assert.notEqual(btn.style, ButtonStyle.Link, 'Career Hub buttons must not use style 5 (Link)');
    assert.ok(typeof btn.custom_id === 'string' && btn.custom_id.startsWith('career_apply:'));
  }

  const fdBtn = buttons.find((b) => b.custom_id === 'career_apply:flight_deck');
  const hrBtn = buttons.find((b) => b.custom_id === 'career_apply:human_resources');
  assert.equal(fdBtn?.label, 'Closed');
  assert.equal(fdBtn?.disabled, true);
  assert.equal(fdBtn?.style, ButtonStyle.Secondary);

  assert.equal(hrBtn?.label, 'Apply');
  assert.equal(hrBtn?.disabled, false);
  assert.equal(hrBtn?.style, ButtonStyle.Primary);

  assert.ok(collectTextDisplayChars(json) < 4000);
});

test('C-AC2b: Agreements, Question, Recorded, Accepted, Denied & oversized Review payloads comply with Components V2 limits', () => {
  const app = makeApp({
    departmentKey: 'flight_operator',
    departmentName: 'Flight Operator',
    answers: Array.from({ length: 15 }, (_, i) => ({
      questionNumber: i + 1,
      question: DEPARTMENTS.flight_operator.questions[i],
      answer: `Detailed candidate response #${i + 1}: ` + 'aviation '.repeat(60),
      answeredAt: 1750000100 + i * 30,
    })),
  });

  const agreementJson = buildAgreementDmPayload(app, 15).components.map((c) => c.toJSON());
  const agreeButtons = collectButtons(agreementJson);
  assert.equal(agreeButtons.length, 2);
  assert.ok(collectTextDisplayChars(agreementJson) < 4000);

  const qPayload = buildQuestionDmPayload(app, DEPARTMENTS.flight_operator.questions[0], 15);
  assert.equal(qPayload.flags, MessageFlags.IsComponentsV2);

  const recordedJson = buildRecordedDmPayload().components.map((c) => c.toJSON());
  assert.ok(JSON.stringify(recordedJson).includes('Application Recorded'));

  const acceptedText = JSON.stringify(buildAcceptedDmPayload(app, '1576376017671422080').components.map((c) => c.toJSON()));
  assert.ok(acceptedText.includes('<@500001>'));
  assert.ok(acceptedText.includes('Flight Operator Application'));
  assert.ok(acceptedText.includes('<#1576376017671422080>'));
  assert.equal(/\{user\}|\[user\]|\[applicationtype\]|\[reason\]/.test(acceptedText), false);

  const deniedText = JSON.stringify(buildDeniedDmPayload(app, 'Needs more detail', '1576376017671422080').components.map((c) => c.toJSON()));
  assert.ok(deniedText.includes('<@500001>'));
  assert.ok(deniedText.includes('Needs more detail'));
  assert.equal(/\{user\}|\[user\]|\[applicationtype\]|\[reason\]/.test(deniedText), false);

  const reviewPayload = buildReviewChannelPayload(app, { includeFile: true });
  const reviewJson = reviewPayload.components.map((c) => c.toJSON());
  assert.ok(collectTextDisplayChars(reviewJson) < 4000, 'Main review card must stay under 4000 chars');
  assert.equal(reviewPayload.files?.length, 1);
  assert.ok(JSON.stringify(reviewJson).includes('application-app_1234567890abcdef.md'));
  assert.equal(JSON.stringify(reviewJson).includes('.txt'), false);

  const reviewButtons = collectButtons(reviewJson);
  assert.equal(reviewButtons.length, 2);
  assert.equal(reviewButtons[0].label, 'Accept');
  assert.equal(reviewButtons[0].disabled, false);
  assert.equal(reviewButtons[1].label, 'Deny');
  assert.equal(reviewButtons[1].disabled, false);

  // Decided review card disables buttons and includes decision badge
  const acceptedReview = buildReviewChannelPayload(
    {
      ...app,
      status: 'ACCEPTED',
      reviewedBy: '900001',
      reviewReason: 'Strong answers',
      reviewedAt: 1750005000000,
    },
    { roleNote: 'Assigned <@&123>', includeFile: true },
  );
  const acceptedReviewJson = acceptedReview.components.map((c) => c.toJSON());
  const acceptedBtns = collectButtons(acceptedReviewJson);
  assert.equal(acceptedBtns[0].disabled, true);
  assert.equal(acceptedBtns[1].disabled, true);
  assert.ok(JSON.stringify(acceptedReviewJson).includes('ACCEPTED'));

  // Markdown transcript preserves full unclipped answers (5,000+ chars) with clean Markdown headings
  const hugeAnswer = `START_MARKER\n${'Sentence with rich aviation detail. '.repeat(150)}\nEND_MARKER`;
  const hugeApp = makeApp({
    departmentKey: 'flight_deck',
    departmentName: 'Flight Deck',
    answers: [
      {
        questionNumber: 1,
        question: DEPARTMENTS.flight_deck.questions[0],
        answer: hugeAnswer,
        answeredAt: 1750000100,
      },
    ],
  });
  const hugeMd = buildReviewMarkdownTranscript(hugeApp);
  assert.ok(hugeMd.startsWith('# Virgin Atlantic — Staff Application'));
  assert.ok(hugeMd.includes(`## Q1. ${DEPARTMENTS.flight_deck.questions[0]}`));
  assert.ok(hugeMd.includes('START_MARKER'));
  assert.ok(hugeMd.includes('END_MARKER'));

  const transcriptMd = buildReviewMarkdownTranscript(app);
  assert.ok(transcriptMd.includes('## Q15. Any more notes and questions?'));
  assert.ok(transcriptMd.includes('Detailed candidate response #15'));
});

test('C-AC7: HR discussion thread name clamps <=100 chars and pings configured review roles cleanly', () => {
  const longThreadName = formatReviewThreadName(
    'Public Relations & Corporate Communications',
    'super_extraordinarily_long_discord_applicant_username_that_exceeds_one_hundred_characters_easily',
    'tRO6jytSt8icNz1Fh1ut',
  );
  assert.ok(longThreadName.length <= 100);
  assert.ok(longThreadName.endsWith('(tRO6jy)'));

  const app = makeApp({
    appId: 'tRO6jytSt8icNz1Fh1ut',
    departmentName: 'Flight Operator',
    username: 'aviator_va',
  });

  const withRoles = buildReviewThreadStarterContent(app, ['111222333', '444555666']);
  assert.ok(withRoles.includes('<@&111222333>'));
  assert.ok(withRoles.includes('<@&444555666>'));
  assert.ok(withRoles.includes('<@500001>'));

  const withoutRoles = buildReviewThreadStarterContent(app, []);
  assert.equal(withoutRoles.includes('<@&'), false);
  assert.ok(withoutRoles.includes('New **Flight Operator** application ready for HR review!'));

  const decisionMsg = buildReviewThreadDecisionContent(
    {
      appId: app.appId,
      status: 'DENIED',
      reviewedBy: '1383344931850027103',
      reviewReason: 'Spam Application, denied',
      reviewedAt: 1750005000000,
    },
    undefined,
  );
  assert.ok(decisionMsg.includes('APPLICATION DENIED'));
  assert.ok(decisionMsg.includes('Spam Application, denied'));
  assert.ok(decisionMsg.includes('locked and archived'));
});

test('C-AC3: parseCareerCustomId handles all 2-part and 3-part IDs within 100 chars', () => {
  assert.deepEqual(parseCareerCustomId('career_apply:media_team'), {
    kind: 'apply',
    departmentKey: 'media_team',
  });
  assert.deepEqual(parseCareerCustomId('career_agree:app123'), {
    kind: 'agree',
    appId: 'app123',
  });
  assert.deepEqual(parseCareerCustomId('career_disagree:app123'), {
    kind: 'disagree',
    appId: 'app123',
  });
  assert.deepEqual(parseCareerCustomId('career_cancel:app123'), {
    kind: 'cancel',
    appId: 'app123',
  });
  assert.deepEqual(parseCareerCustomId('career_review:accept:app123'), {
    kind: 'review',
    decision: 'accept',
    appId: 'app123',
  });
  assert.deepEqual(parseCareerCustomId('career_review_modal:deny:app123'), {
    kind: 'review_modal',
    decision: 'deny',
    appId: 'app123',
  });
  assert.equal(parseCareerCustomId('career_apply:not_real'), null);
  assert.equal(parseCareerCustomId('host:ed:flight1'), null);
});

test('C-AC4: eligibility enforces active session block, PENDING_REVIEW block, and 24h DENIED cooldown', () => {
  const nowMs = 1_750_100_000_000;

  assert.equal(
    evaluateApplicationEligibility([makeApp({ status: 'IN_PROGRESS', departmentKey: 'cabin_crew' })], 'flight_deck', nowMs).allowed,
    false,
  );

  assert.equal(
    evaluateApplicationEligibility([makeApp({ status: 'PENDING_REVIEW', departmentKey: 'flight_deck' })], 'flight_deck', nowMs).allowed,
    false,
  );

  // Different department while first is PENDING_REVIEW is allowed
  assert.equal(
    evaluateApplicationEligibility([makeApp({ status: 'PENDING_REVIEW', departmentKey: 'flight_deck' })], 'cabin_crew', nowMs).allowed,
    true,
  );

  // Denied < 24h blocks same department, allows after 24h
  const recentDenial = makeApp({
    status: 'DENIED',
    departmentKey: 'ground_crew',
    reviewedAt: nowMs - (DENIAL_COOLDOWN_MS - 60_000),
  });
  assert.equal(evaluateApplicationEligibility([recentDenial], 'ground_crew', nowMs).allowed, false);

  const oldDenial = makeApp({
    status: 'DENIED',
    departmentKey: 'ground_crew',
    reviewedAt: nowMs - DENIAL_COOLDOWN_MS,
  });
  assert.equal(evaluateApplicationEligibility([oldDenial], 'ground_crew', nowMs).allowed, true);

  // EXPIRED & DECLINED_AGREEMENT allow immediate retry
  assert.equal(
    evaluateApplicationEligibility(
      [makeApp({ status: 'EXPIRED' }), makeApp({ status: 'DECLINED_AGREEMENT' })],
      'flight_deck',
      nowMs,
    ).allowed,
    true,
  );
});

test('C-AC5: 10-minute per-question expiration check expires strictly after questionExpiresAt', () => {
  const app = makeApp({
    status: 'IN_PROGRESS',
    questionStartedAt: 1750000000,
    questionExpiresAt: 1750000600,
  });

  assert.equal(shouldExpireCareerApp(app, 1750000600), false);
  assert.equal(shouldExpireCareerApp(app, 1750000601), true);
  assert.equal(shouldExpireCareerApp({ ...app, status: 'PENDING_REVIEW' }, 1750009999), false);
});
