import { CabinClass } from '../types/flight.js';

export interface ClassPreset {
  key: 'ALL' | 'UPPER_PREMIUM' | 'UPPER' | 'PREMIUM' | 'ECONOMY';
  label: string;
  allowedClasses: CabinClass[];
}

export const CABIN_CLASS_PRESETS: Record<ClassPreset['key'], ClassPreset> = {
  ALL: {
    key: 'ALL',
    label: 'Upper Class / Premium / Economy',
    allowedClasses: [CabinClass.UPPER, CabinClass.PREMIUM, CabinClass.ECONOMY],
  },
  UPPER_PREMIUM: {
    key: 'UPPER_PREMIUM',
    label: 'Upper Class & Premium',
    allowedClasses: [CabinClass.UPPER, CabinClass.PREMIUM],
  },
  UPPER: {
    key: 'UPPER',
    label: 'Upper Class',
    allowedClasses: [CabinClass.UPPER],
  },
  PREMIUM: {
    key: 'PREMIUM',
    label: 'Premium',
    allowedClasses: [CabinClass.PREMIUM],
  },
  ECONOMY: {
    key: 'ECONOMY',
    label: 'Economy',
    allowedClasses: [CabinClass.ECONOMY],
  },
};

export function resolveCabinClassPreset(key: string): ClassPreset {
  if (key in CABIN_CLASS_PRESETS) {
    return CABIN_CLASS_PRESETS[key as ClassPreset['key']];
  }
  return CABIN_CLASS_PRESETS.ALL;
}

export function parseRoleIds(raw?: string): string[] {
  if (!raw) {
    return [];
  }
  return raw
    .split(',')
    .map((id) => id.trim())
    .filter((id) => id.length > 0);
}

export function hasAnyRole(
  memberRoleIds: readonly string[],
  allowedRoleIds: readonly string[],
): boolean {
  if (allowedRoleIds.length === 0 || memberRoleIds.length === 0) {
    return false;
  }
  const allowedSet = new Set(allowedRoleIds);
  return memberRoleIds.some((roleId) => allowedSet.has(roleId));
}

export function extractMemberRoleIds(member: unknown): string[] {
  if (!member || typeof member !== 'object') {
    return [];
  }
  const roles = (member as { roles?: unknown }).roles;
  if (!roles) {
    return [];
  }
  if (Array.isArray(roles)) {
    return roles.filter((r): r is string => typeof r === 'string');
  }
  if (typeof roles === 'object' && 'cache' in roles) {
    const cache = (roles as { cache?: Map<string, unknown> }).cache;
    if (cache && typeof cache.keys === 'function') {
      return Array.from(cache.keys());
    }
  }
  return [];
}

export interface ClassRoleConfig {
  classUpper: readonly string[];
  classPremium: readonly string[];
  classEconomy: readonly string[];
}

export function selectHighestCabinClass(
  memberRoleIds: readonly string[],
  allowedClasses: readonly CabinClass[],
  roleConfig: ClassRoleConfig,
): CabinClass | null {
  const allowedSet = new Set(
    allowedClasses.length > 0
      ? allowedClasses
      : [CabinClass.UPPER, CabinClass.PREMIUM, CabinClass.ECONOMY],
  );

  if (allowedSet.has(CabinClass.UPPER) && hasAnyRole(memberRoleIds, roleConfig.classUpper)) {
    return CabinClass.UPPER;
  }
  if (allowedSet.has(CabinClass.PREMIUM) && hasAnyRole(memberRoleIds, roleConfig.classPremium)) {
    return CabinClass.PREMIUM;
  }
  if (allowedSet.has(CabinClass.ECONOMY) && hasAnyRole(memberRoleIds, roleConfig.classEconomy)) {
    return CabinClass.ECONOMY;
  }
  return null;
}
