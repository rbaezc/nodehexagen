import { ProjectChoices } from './types.js';

/**
 * Generates src/infrastructure/config/env.ts: a single, eagerly-validated source of truth for
 * process.env. Fails fast (process.exit(1) with a readable report) instead of letting individual
 * modules fall back to unsafe defaults (e.g. an empty JWT secret).
 */
export function buildEnvSchema(choices: ProjectChoices): string {
  const { orm, auth } = choices;

  const schemaFields: string[] = [
    `  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),`,
    `  PORT: z.coerce.number().int().positive().default(3000),`,
    `  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),`,
    `  CORS_ORIGIN: z.string().optional(),`,
    `  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),`,
    `  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),`,
    `  BODY_LIMIT_BYTES: z.coerce.number().int().positive().default(1_048_576),`,
  ];

  if (orm === 'Prisma' || orm === 'Drizzle') {
    schemaFields.push(`  DATABASE_URL: z.string().url(),`);
  } else if (orm === 'Mongoose') {
    schemaFields.push(`  MONGO_URI: z.string().min(1, 'MONGO_URI is required'),`);
  }

  if (auth === 'JWT') {
    schemaFields.push(
      `  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters long'),`,
      `  JWT_EXPIRES_IN: z.string().default('1h'),`,
    );
  }

  return `import { z } from 'zod';

const envSchema = z.object({
${schemaFields.join('\n')}
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error('\\n\\u274c Invalid environment configuration:');
    for (const issue of parsed.error.issues) {
      console.error(\`  - \${issue.path.join('.')}: \${issue.message}\`);
    }
    process.exit(1);
  }
  return parsed.data;
}

// Validated eagerly, at import time: the process should refuse to start rather than run with
// missing/invalid config (e.g. a falsy JWT secret) silently substituted in.
export const env = loadEnv();
`;
}
