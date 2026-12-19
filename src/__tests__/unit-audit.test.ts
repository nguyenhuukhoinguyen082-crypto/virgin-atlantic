import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageFlags } from 'discord.js';
import {
  AUDIT_ACCENT_COLORS,
  buildAuditLogPayload,
  sanitizeAuditDetails,
} from '../templates/auditComponents.js';
import { buildAuditLogRecord } from '../services/auditService.js';
import type { AuditCategory, AuditLogRecord } from '../types/audit.js';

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

function makeAuditRecord(overrides: Partial<AuditLogRecord> = {}): AuditLogRecord {
  return {
    logId: 'log_123456',
    category: 'FLIGHT',
    action: 'FLIGHT_CREATED',
    guildId: '1576376016270655631',
    actorId: '100001',
    targetUserId: null,
    flightId: 'flight_1',
    appId: null,
    summary: 'Created Flight VS45 (LHR -> JFK)',
    details: {
      flightNumber: 'VS45',
      route: 'LHR -> JFK',
    },
    channelMsgId: null,
    createdAt: 1750000000000,
    ...overrides,
  };
}

test('A-AC1: Components V2 audit payloads enforce category colors, no content/embeds, and <4000 chars', () => {
  const categories: AuditCategory[] = ['FLIGHT', 'BOOKING', 'CREW', 'CAREER'];
  const colorsSeen = new Set<number>();

  for (const category of categories) {
    const oversizedDetails: Record<string, string> = {};
    for (let i = 0; i < 40; i++) {
      oversizedDetails[`field_${i}`] = 'very long metadata value '.repeat(12);
    }

    const record = makeAuditRecord({
      category,
      summary: 'Oversized summary '.repeat(60),
      details: oversizedDetails,
    });

    const payload = buildAuditLogPayload(record);
    assert.equal(payload.flags, MessageFlags.IsComponentsV2);
    assert.equal('content' in payload, false);
    assert.equal('embeds' in payload, false);

    const json = payload.components.map((c) => c.toJSON()) as unknown as Array<Record<string, unknown>>;
    assert.equal(json[0].accent_color, AUDIT_ACCENT_COLORS[category]);
    colorsSeen.add(AUDIT_ACCENT_COLORS[category]);
    assert.ok(collectTextDisplayChars(json) < 4000, `${category} card exceeded 4000 chars`);
  }

  assert.equal(colorsSeen.size, 4);
});

test('A-AC2: Career audit payload attaches .md transcript via FileBuilder when provided', () => {
  const record = makeAuditRecord({
    category: 'CAREER',
    action: 'CAREER_SUBMITTED',
    flightId: null,
    appId: 'app_abc123',
    targetUserId: '500001',
    summary: 'Submitted Flight Deck application (14 Q&As)',
  });

  const withoutFile = buildAuditLogPayload(record);
  assert.equal(withoutFile.files, undefined);

  const withFile = buildAuditLogPayload(record, {
    filename: 'application-app_abc123.md',
    content: '# Virgin Atlantic — Staff Application\n\n## Q1. Question?\n\nAnswer here',
  });
  assert.equal(withFile.files?.length, 1);
  const serialized = JSON.stringify(withFile.components.map((c) => c.toJSON()));
  assert.ok(serialized.includes('attachment://application-app_abc123.md'));
});

test('A-AC3: sanitizeAuditDetails and buildAuditLogRecord eliminate undefined Firestore fields', () => {
  const clean = sanitizeAuditDetails({
    definedStr: 'VS45',
    missingField: undefined,
    nullField: null,
    count: 12,
    active: true,
  });

  assert.deepEqual(clean, {
    definedStr: 'VS45',
    missingField: null,
    nullField: null,
    count: 12,
    active: true,
  });

  const rec = buildAuditLogRecord('log_99', 'guild_1', {
    category: 'CAREER',
    action: 'CAREER_ACCEPTED',
    actorId: 'staff_1',
    targetUserId: 'applicant_1',
    appId: 'app_1',
    summary: 'Accepted candidate',
    details: {
      roleNote: undefined,
      departmentName: 'Flight Deck',
    },
  });

  assert.equal(rec.logId, 'log_99');
  assert.equal(rec.guildId, 'guild_1');
  assert.equal(rec.flightId, null);
  assert.equal(rec.details.roleNote, null);
  assert.equal(rec.details.departmentName, 'Flight Deck');
});
