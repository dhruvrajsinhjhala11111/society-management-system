// Minimal redacting logger. Strips secret-looking keys before printing.
const SECRET_PATTERN = /pass(word)?|secret|token|otp|authorization|cookie|api[-_]?key|credential/i;

const redact = (value, depth = 0) => {
  if (depth > 4 || value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SECRET_PATTERN.test(k) ? '[REDACTED]' : redact(v, depth + 1);
    }
    return out;
  }
  if (typeof value === 'string' && SECRET_PATTERN.test(value) && value.length > 24) {
    return '[REDACTED]';
  }
  return value;
};

const format = (level, msg, meta) => {
  const ts = new Date().toISOString();
  const safeMeta = meta === undefined ? '' : ` ${JSON.stringify(redact(meta))}`;
  return `[${ts}] ${level.toUpperCase()} ${msg}${safeMeta}`;
};

module.exports = {
  info: (msg, meta) => console.log(format('info', msg, meta)),
  warn: (msg, meta) => console.warn(format('warn', msg, meta)),
  error: (msg, meta) => console.error(format('error', msg, meta)),
};
