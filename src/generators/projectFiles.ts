import { Orm, ProjectChoices } from './types.js';

export const gitignoreContent = `node_modules/
dist/
.env
*.log
coverage/
`;

function ormEnvLines(orm: Orm, real: boolean): string[] {
  if (orm === 'Prisma' || orm === 'Drizzle') {
    const url = real
      ? 'postgresql://postgres:changeme_local_only@localhost:5432/hexagon_db?schema=public'
      : 'postgresql://user:password@localhost:5432/db_name?schema=public';
    return [`DATABASE_URL="${url}"`];
  }
  if (orm === 'Mongoose') {
    const uri = real ? 'mongodb://localhost:27017/hexagon_db' : 'mongodb://localhost:27017/db_name';
    return [`MONGO_URI="${uri}"`];
  }
  return [];
}

export function buildEnvFiles(choices: ProjectChoices): { env: string; example: string } {
  const { orm, auth } = choices;

  const buildFor = (real: boolean): string => {
    const lines = [
      'NODE_ENV=development',
      ...ormEnvLines(orm, real),
      'PORT=3000',
      '# Comma-separated list of allowed origins; leave unset to allow all in dev',
      'CORS_ORIGIN=',
      '# One of: fatal, error, warn, info, debug, trace',
      'LOG_LEVEL=info',
      'RATE_LIMIT_MAX=100',
      'RATE_LIMIT_WINDOW_MS=60000',
      '# 1 MiB',
      'BODY_LIMIT_BYTES=1048576',
    ];
    if (auth === 'JWT') {
      lines.push('# Must be at least 32 characters long; src/infrastructure/config/env.ts refuses to start otherwise.');
      lines.push(real ? `JWT_SECRET=${randomPlaceholderSecret()}` : 'JWT_SECRET=replace_with_a_long_random_secret_min_32_chars');
      lines.push('JWT_EXPIRES_IN=1h');
    }
    return `${lines.join('\n')}\n`;
  };

  return { env: buildFor(true), example: buildFor(false) };
}

function randomPlaceholderSecret(): string {
  return Array.from({ length: 32 }, () => Math.floor(Math.random() * 36).toString(36)).join('');
}

export function buildDockerfile(): string {
  return `FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY --from=builder /app/dist ./dist
EXPOSE 3000
CMD ["node", "dist/index.js"]
`;
}

export const dockerIgnoreContent = `node_modules
dist
.env
Dockerfile
docker-compose.yml
`;

export function buildDockerCompose(orm: Orm): string {
  const dependsOn = orm === 'None' ? '' : `\n    depends_on:\n      - db`;

  const dbService =
    orm === 'Prisma' || orm === 'Drizzle'
      ? `\n  db:
    image: postgres:15-alpine
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: changeme_local_only
      POSTGRES_DB: hexagon_db
    ports:
      - "5432:5432"
    volumes:
      - postgres_data:/var/lib/postgresql/data
`
      : orm === 'Mongoose'
        ? `\n  db:
    image: mongo:7
    ports:
      - "27017:27017"
    volumes:
      - mongo_data:/data/db
`
        : '';

  const volumesBlock =
    orm === 'Prisma' || orm === 'Drizzle'
      ? `\nvolumes:\n  postgres_data:\n`
      : orm === 'Mongoose'
        ? `\nvolumes:\n  mongo_data:\n`
        : '';

  return `version: '3.8'
services:
  api:
    build: .
    ports:
      - "3000:3000"
    environment:
      - PORT=3000
      - NODE_ENV=development${dependsOn}
    volumes:
      - .:/app
      - /app/node_modules
${dbService}${volumesBlock}`;
}

export const prettierrcContent = `{
  "semi": true,
  "trailingComma": "all",
  "singleQuote": true,
  "printWidth": 120,
  "tabWidth": 2
}
`;

// Flat config (ESLint 9 / @typescript-eslint 8), matching NodeHexaGen's own eslint.config.js
// shape rather than the legacy .eslintrc.json format. argsIgnorePattern lets generated code use a
// leading underscore (e.g. InMemoryXRepository's _ctx) to signal "intentionally unused".
export const eslintConfigContent = `import tseslint from '@typescript-eslint/eslint-plugin';
import tsParser from '@typescript-eslint/parser';

export default [
  {
    ignores: ['dist/**', 'node_modules/**'],
  },
  {
    // routes/index.ts and container.ts pre-declare a couple of imports with an inline
    // eslint-disable comment for the zero-resource state right after \`init\` (see gen:resource's
    // marker-injection docs) - those comments read as "unused" once a resource makes the import
    // genuinely used, which ESLint 9's flat config reports by default. That's expected, not a bug.
    linterOptions: {
      reportUnusedDisableDirectives: 'off',
    },
  },
  {
    files: ['src/**/*.ts', 'tests/**/*.ts'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
      globals: {
        process: 'readonly',
        console: 'readonly',
        require: 'readonly',
        module: 'readonly',
        __dirname: 'readonly',
      },
    },
    plugins: {
      '@typescript-eslint': tseslint,
    },
    rules: {
      ...tseslint.configs.recommended.rules,
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
    },
  },
];
`;

export const jestConfigContent = `import type { Config } from 'jest';

const config: Config = {
  preset: 'ts-jest/presets/default-esm',
  testEnvironment: 'node',
  extensionsToTreatAsEsm: ['.ts'],
  moduleNameMapper: {
    '^(\\\\.{1,2}/.*)\\\\.js$': '$1',
  },
  transform: {
    '^.+\\\\.tsx?$': [
      'ts-jest',
      {
        useESM: true,
      },
    ],
  },
  testMatch: ['**/?(*.)+(spec|test).[tj]s?(x)'],
  // Integration tests need a real testcontainers-backed database (see jest.integration.config.ts)
  // and shouldn't slow down or fail the fast unit-test loop when Docker isn't running.
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/tests/integration/'],
  passWithNoTests: true,
};

export default config;
`;

/** `hasIntegrationTests` (orm !== 'None') adds a `npm run test:integration` step - GitHub-hosted
 * ubuntu-latest runners ship Docker already, so testcontainers works with no extra `services:`
 * config. `npm audit` is non-blocking (continue-on-error) so a new transitive advisory doesn't
 * fail CI outright - it still surfaces in the log for a human to act on. */
export function buildGeneratedProjectCi(hasIntegrationTests: boolean): string {
  const integrationStep = hasIntegrationTests ? `\n      - run: npm run test:integration` : '';
  return `name: CI

on:
  push:
    branches: [ "main" ]
  pull_request:
    branches: [ "main" ]

jobs:
  build:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        node-version: [20.x, 22.x]
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: \${{ matrix.node-version }}
          cache: 'npm'
      - run: npm ci
      - run: npm run lint
      - run: npm run build
      - run: npm test${integrationStep}
      - run: npm audit --audit-level=high
        continue-on-error: true
`;
}

/** koa-ratelimit, @koa/cors and koa-pino-logger ship no type declarations and have no @types/*
 * package; without this, a freshly generated Koa project fails `tsc` under strict/noImplicitAny.
 * Kept as a standalone global-script .d.ts (no top-level import/export) - these shorthand ambient
 * declarations must live in a script file, not a module file, to register as ambient project-wide. */
export const koaShimsContent = `declare module 'koa-ratelimit';
declare module '@koa/cors';
declare module 'koa-pino-logger';
`;

/** Augments Node's IncomingMessage and Koa's Context with the id/log properties koa-pino-logger
 * attaches at runtime (the ambient module declaration above makes koa-pino-logger's own types
 * 'any', so it teaches TS nothing about those). Kept in its own file with a top-level `export {}`
 * so `declare module 'koa' { ... }` / `declare module 'http' { ... }` are parsed as augmentations
 * that merge with @types/koa and Node's built-in http types, rather than replacing them outright
 * (which happens if this content is mixed into a global-script file like koaShimsContent above). */
export const koaAugmentContent = `export {};

declare module 'http' {
  interface IncomingMessage {
    id?: string | number;
  }
}

declare module 'koa' {
  interface BaseContext {
    log: import('pino').Logger;
  }
}
`;

export const domainExceptionContent = `export class DomainException extends Error {
  constructor(public readonly message: string, public readonly statusCode: number = 400) {
    super(message);
    this.name = 'DomainException';
  }
}
`;
