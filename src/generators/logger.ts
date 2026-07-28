/**
 * Generates src/infrastructure/logging/logger.ts: a single pino instance shared by all three
 * frameworks (rather than each framework wiring its own), with a best-effort redaction list for
 * common secret-shaped fields. Project authors should extend the list for their own sensitive
 * fields - it's a default, not an exhaustive guarantee.
 */
export function buildLoggerModule(): string {
  return `import pino from 'pino';
import { env } from '../config/env.js';

export const loggerOptions: pino.LoggerOptions = {
  level: env.LOG_LEVEL,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      'req.body.password',
      'req.body.token',
      '*.password',
      '*.secret',
    ],
    censor: '[REDACTED]',
  },
  ...(env.NODE_ENV !== 'production'
    ? { transport: { target: 'pino-pretty', options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname' } } }
    : {}),
};

// General-purpose logger instance for non-request-scoped logging (startup messages, background
// work) and for Express/Koa, which attach it as-is via pino-http/koa-pino-logger. Fastify instead
// builds its own internal pino instance directly from \`loggerOptions\` (see src/index.ts) rather
// than reusing this instance, to avoid a generic Logger-type mismatch between pino's own types
// and Fastify's FastifyBaseLogger when threading a pre-built instance through server.<method>.
export const logger = pino(loggerOptions);
`;
}
