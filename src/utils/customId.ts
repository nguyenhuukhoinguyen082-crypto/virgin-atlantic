export interface ParsedCustomId {
  prefix: string;
  action: string;
  flightId: string;
  extra?: string;
}

const MAX_CUSTOM_ID_LENGTH = 100;

export function buildCustomId(
  prefix: string,
  action: string,
  flightId: string,
  extra?: string,
): string {
  const parts = extra !== undefined ? [prefix, action, flightId, extra] : [prefix, action, flightId];
  const id = parts.join(':');
  if (id.length > MAX_CUSTOM_ID_LENGTH) {
    throw new Error(`Discord customId exceeds ${MAX_CUSTOM_ID_LENGTH} chars (${id.length}): ${id}`);
  }
  return id;
}

export function parseCustomId(raw: string): ParsedCustomId | null {
  if (!raw || typeof raw !== 'string') {
    return null;
  }
  const parts = raw.split(':');
  if (parts.length < 3 || parts.length > 4) {
    return null;
  }
  const [prefix, action, flightId, extra] = parts;
  if (!prefix || !action || !flightId) {
    return null;
  }
  return extra !== undefined
    ? { prefix, action, flightId, extra }
    : { prefix, action, flightId };
}
