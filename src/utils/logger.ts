type LogLevel = 'INFO' | 'WARN' | 'ERROR';

function formatMessage(level: LogLevel, scope: string, message: string, meta?: unknown): string {
  const ts = new Date().toISOString();
  const base = `[${ts}] [${level}] [${scope}] ${message}`;
  if (meta === undefined) {
    return base;
  }
  if (meta instanceof Error) {
    return `${base} — ${meta.stack || meta.message}`;
  }
  try {
    return `${base} ${JSON.stringify(meta)}`;
  } catch {
    return `${base} ${String(meta)}`;
  }
}

export const logger = {
  info(scope: string, message: string, meta?: unknown): void {
    console.log(formatMessage('INFO', scope, message, meta));
  },
  warn(scope: string, message: string, meta?: unknown): void {
    console.warn(formatMessage('WARN', scope, message, meta));
  },
  error(scope: string, message: string, meta?: unknown): void {
    console.error(formatMessage('ERROR', scope, message, meta));
  },
};
