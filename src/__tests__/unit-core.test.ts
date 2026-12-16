import test from 'node:test';
import assert from 'node:assert/strict';
import { CabinClass } from '../types/flight.js';
import { buildCustomId, parseCustomId } from '../utils/customId.js';
import {
  hasAnyRole,
  parseRoleIds,
  resolveCabinClassPreset,
  selectHighestCabinClass,
} from '../utils/permissions.js';
import {
  assignNextSeat,
  generateBookingRef,
  isValidHttpUrl,
  normalizeFlightNumber,
  parseFlexibleTimeInput,
  validateDepartureUnix,
} from '../templates/messages.js';

test('AC-1.1: customId builds, parses, and enforces 100-char Discord limit', () => {
  const id = buildCustomId('host', 'em', 'AbCdEfGhIjKlMnOpQrSt', 'core');
  assert.equal(id, 'host:em:AbCdEfGhIjKlMnOpQrSt:core');
  assert.ok(id.length <= 100);

  const parsed = parseCustomId(id);
  assert.deepEqual(parsed, {
    prefix: 'host',
    action: 'em',
    flightId: 'AbCdEfGhIjKlMnOpQrSt',
    extra: 'core',
  });

  assert.throws(() => buildCustomId('host', 'em', 'x'.repeat(95), 'core'));
  assert.equal(parseCustomId('invalid'), null);
});

test('AC-1.2: parseRoleIds and hasAnyRole handle comma-separated role lists', () => {
  const roles = parseRoleIds(' 111 , 222, ,333 ');
  assert.deepEqual(roles, ['111', '222', '333']);
  assert.equal(hasAnyRole(['999', '222'], roles), true);
  assert.equal(hasAnyRole(['999', '888'], roles), false);
  assert.equal(hasAnyRole([], roles), false);
});

test('AC-1.3: cabin_class presets and highest eligible class selection', () => {
  const all = resolveCabinClassPreset('ALL');
  assert.equal(all.label, 'Upper Class / Premium / Economy');
  assert.deepEqual(all.allowedClasses, [
    CabinClass.UPPER,
    CabinClass.PREMIUM,
    CabinClass.ECONOMY,
  ]);

  const roleConfig = {
    classUpper: ['u1'],
    classPremium: ['p1'],
    classEconomy: ['e1'],
  };

  assert.equal(
    selectHighestCabinClass(['e1', 'u1'], all.allowedClasses, roleConfig),
    CabinClass.UPPER,
  );
  assert.equal(
    selectHighestCabinClass(['u1'], [CabinClass.ECONOMY], roleConfig),
    null,
  );
  assert.equal(
    selectHighestCabinClass(['p1', 'e1'], [CabinClass.PREMIUM, CabinClass.ECONOMY], roleConfig),
    CabinClass.PREMIUM,
  );
});

test('AC-1.4: seat assignment avoids collisions after cancellation and PNR matches format', () => {
  assert.equal(assignNextSeat(CabinClass.UPPER, ['1A', '2A']), '1K');
  assert.equal(assignNextSeat(CabinClass.PREMIUM, ['10A', '10C']), '10H');
  assert.equal(assignNextSeat(CabinClass.ECONOMY, []), '26A');

  const ref = generateBookingRef(new Set());
  assert.match(ref, /^VS[A-Z0-9]{4}$/);
});

test('AC-1.5: 4-hour minimum lead time, flightNumber normalization, URL & flexible time math', () => {
  const now = 1_750_000_000;
  assert.equal(validateDepartureUnix(now + 14399, now, true).valid, false);
  assert.equal(validateDepartureUnix(now + 14400, now, true).valid, true);
  assert.equal(validateDepartureUnix(now + 60, now, false).valid, true);

  assert.equal(normalizeFlightNumber('VS45'), '45');
  assert.equal(normalizeFlightNumber('vs007'), '007');
  assert.equal(isValidHttpUrl('https://www.roblox.com/share?code=123'), true);
  assert.equal(isValidHttpUrl('not-a-url'), false);

  assert.equal(parseFlexibleTimeInput('1750050000', now).unix, 1750050000);
  assert.equal(parseFlexibleTimeInput('<t:1750050000>', now).unix, 1750050000);
  assert.equal(parseFlexibleTimeInput('<t:1750050000:F>', now).unix, 1750050000);
  assert.equal(parseFlexibleTimeInput('<t:1750050000:R>', now).unix, 1750050000);
  assert.equal(parseFlexibleTimeInput('<t:abc:F>', now).unix, null);
  assert.equal(parseFlexibleTimeInput('+30m', now).unix, now + 1800);
  assert.equal(parseFlexibleTimeInput('+2h', now).unix, now + 7200);
  assert.equal(parseFlexibleTimeInput('-15m', now).unix, now - 900);
  assert.equal(parseFlexibleTimeInput('tomorrow', now).unix, null);
});
