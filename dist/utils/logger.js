function formatMessage(level, scope, message, meta) {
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
    }
    catch {
        return `${base} ${String(meta)}`;
    }
}
export const logger = {
    info(scope, message, meta) {
        console.log(formatMessage('INFO', scope, message, meta));
    },
    warn(scope, message, meta) {
        console.warn(formatMessage('WARN', scope, message, meta));
    },
    error(scope, message, meta) {
        console.error(formatMessage('ERROR', scope, message, meta));
    },
};
