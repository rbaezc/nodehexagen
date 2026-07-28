import { Orm, ParsedField } from './types.js';
import { sampleValueFor } from './validation.js';

export interface IntegrationTestSetup {
  /** devDependencies to add when orm !== 'None'. */
  dependencies: Record<string, string>;
  containerSetupContent: string;
  globalSetupContent: string;
  globalTeardownContent: string;
}

/** Real (not mocked) testcontainers-backed Postgres/Mongo lifecycle for integration tests. The
 * container is started once for the whole run (Jest globalSetup, which runs in Jest's main
 * process before it forks test-file workers) and its connection string is written into
 * process.env there - workers forked afterward inherit that env, so a project's own eager
 * src/infrastructure/config/env.ts sees the real container's URL the first time a test file
 * imports it, with no test-specific code path required in application source. */
export function buildIntegrationTestSetup(orm: Orm): IntegrationTestSetup | null {
  if (orm === 'Prisma') {
    return {
      dependencies: {
        testcontainers: '^10.13.0',
        '@testcontainers/postgresql': '^10.13.0',
      },
      containerSetupContent: `import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';

let container: StartedPostgreSqlContainer | undefined;

export async function startContainer(): Promise<string> {
  container = await new PostgreSqlContainer('postgres:16-alpine').start();
  return container.getConnectionUri();
}

export async function stopContainer(): Promise<void> {
  await container?.stop();
  container = undefined;
}
`,
      globalSetupContent: `import { execSync } from 'child_process';
// Jest loads globalSetup/globalTeardown through a plain CJS \`require()\`, bypassing the
// moduleNameMapper that lets regular test files import relative modules with a \`.js\` extension
// and resolve to the \`.ts\` source - so this one import must be extension-less instead.
import { startContainer } from './containerSetup';

export default async function globalSetup() {
  const connectionUri = await startContainer();
  process.env.DATABASE_URL = connectionUri;
  execSync('npx prisma db push --skip-generate --accept-data-loss', {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: connectionUri },
  });
}
`,
      globalTeardownContent: `import { stopContainer } from './containerSetup';

export default async function globalTeardown() {
  await stopContainer();
}
`,
    };
  }

  if (orm === 'Drizzle') {
    return {
      dependencies: {
        testcontainers: '^10.13.0',
        '@testcontainers/postgresql': '^10.13.0',
      },
      containerSetupContent: `import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';

let container: StartedPostgreSqlContainer | undefined;

export async function startContainer(): Promise<string> {
  container = await new PostgreSqlContainer('postgres:16-alpine').start();
  return container.getConnectionUri();
}

export async function stopContainer(): Promise<void> {
  await container?.stop();
  container = undefined;
}
`,
      globalSetupContent: `import { execSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import postgres from 'postgres';
import { startContainer } from './containerSetup';

export default async function globalSetup() {
  const connectionUri = await startContainer();
  process.env.DATABASE_URL = connectionUri;

  // drizzle-kit push:pg (the "just sync my schema.ts, no migrations folder" command) always asks
  // for interactive confirmation before applying structural changes, with no non-interactive
  // escape hatch in this drizzle-kit version - not even piped stdin or CI=true satisfy it, since
  // its prompt reads raw keypresses rather than a line of text. generate:pg is the offline
  // counterpart (it only diffs schema.ts against local migration state, no DB connection or
  // confirmation involved), so it's used here to produce a one-off SQL file into a throwaway temp
  // config + output dir - kept completely separate from any real drizzle/ migrations folder the
  // project might have - which is then applied to the test container directly.
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nodehexagen-drizzle-'));
  const schemaPath = path.join(process.cwd(), 'src/infrastructure/database/schema.ts').split(path.sep).join('/');
  const configPath = path.join(outDir, 'drizzle.config.json');
  fs.writeFileSync(
    configPath,
    JSON.stringify({ schema: schemaPath, out: outDir.split(path.sep).join('/'), driver: 'pg' }),
  );

  try {
    execSync(\`npx drizzle-kit generate:pg --config "\${configPath}"\`, { stdio: 'inherit' });
    const sql = postgres(connectionUri, { max: 1 });
    for (const file of fs.readdirSync(outDir).filter((f) => f.endsWith('.sql'))) {
      await sql.unsafe(fs.readFileSync(path.join(outDir, file), 'utf-8'));
    }
    await sql.end();
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
}
`,
      globalTeardownContent: `import { stopContainer } from './containerSetup';

export default async function globalTeardown() {
  await stopContainer();
}
`,
    };
  }

  if (orm === 'Mongoose') {
    return {
      dependencies: {
        testcontainers: '^10.13.0',
        '@testcontainers/mongodb': '^10.13.0',
      },
      containerSetupContent: `import { MongoDBContainer, StartedMongoDBContainer } from '@testcontainers/mongodb';

let container: StartedMongoDBContainer | undefined;

export async function startContainer(): Promise<string> {
  // @testcontainers/mongodb starts a single-node replica set, not a bare standalone mongod -
  // required for session.withTransaction() (what MongooseUnitOfWork uses) to work at all.
  container = await new MongoDBContainer('mongo:7').start();
  return container.getConnectionString() + '?directConnection=true';
}

export async function stopContainer(): Promise<void> {
  await container?.stop();
  container = undefined;
}
`,
      globalSetupContent: `import { startContainer } from './containerSetup';

export default async function globalSetup() {
  process.env.MONGO_URI = await startContainer();
}
`,
      globalTeardownContent: `import { stopContainer } from './containerSetup';

export default async function globalTeardown() {
  await stopContainer();
}
`,
    };
  }

  return null;
}

/** Separate Jest project for integration tests: same transform as the unit-test jest.config.ts,
 * but only matches tests/integration/**, wires the testcontainers globalSetup/globalTeardown, and
 * allows a longer timeout since starting a container can take several seconds. */
export const integrationJestConfigContent = `import type { Config } from 'jest';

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
  testMatch: ['**/tests/integration/**/*.test.ts'],
  globalSetup: '<rootDir>/tests/integration/globalSetup.ts',
  globalTeardown: '<rootDir>/tests/integration/globalTeardown.ts',
  testTimeout: 60_000,
  passWithNoTests: true,
};

export default config;
`;

/** Generated per-resource (gen:resource, orm !== 'None'): exercises the real ORM repository
 * against the testcontainers-backed database, and proves unitOfWork.execute() is genuinely
 * atomic by forcing a mid-transaction throw and asserting nothing was persisted. */
export function buildResourceIntegrationTest(
  orm: Orm,
  className: string,
  camelName: string,
  fields: ParsedField[],
): string {
  const classPrefix = orm === 'Prisma' ? 'Prisma' : orm === 'Drizzle' ? 'Drizzle' : 'Mongoose';
  const repoClass = `${classPrefix}${className}Repository`;
  const uowClass = `${classPrefix}UnitOfWork`;
  const idExpr = 'crypto.randomUUID()';

  const buildEntity = (idVar: string) =>
    `new ${className}(\n      ${idVar},\n${fields.map((f) => `      ${sampleValueFor(f.type)},`).join('\n')}\n    )`;

  // Prisma/Drizzle's shared clients are ready to use as soon as they're imported (the connection
  // string is baked in at construction time from env). Mongoose's driver instead requires an
  // explicit, separate mongoose.connect() call before any query - without it, every operation
  // just buffers in memory until it times out, which is exactly what a fresh testcontainers DB
  // with nothing but an env var pointing at it would otherwise do here.
  const mongooseConnectImport = orm === 'Mongoose' ? `\nimport mongoose from 'mongoose';\nimport { connectDB } from '../../../src/infrastructure/database/mongoose.js';` : '';
  const mongooseLifecycle =
    orm === 'Mongoose'
      ? `\n  beforeAll(async () => {\n    await connectDB();\n  });\n\n  afterAll(async () => {\n    await mongoose.disconnect();\n  });\n`
      : '';

  return `import { ${repoClass} } from '../../../src/infrastructure/database/${repoClass}.js';
import { ${uowClass} } from '../../../src/infrastructure/database/${uowClass}.js';
import { ${className} } from '../../../src/domain/entities/${className}.js';${mongooseConnectImport}

describe('${repoClass} (integration)', () => {
  const repository = new ${repoClass}();
  const unitOfWork = new ${uowClass}();
${mongooseLifecycle}
  it('persists and retrieves a real record from the database', async () => {
    const id = ${idExpr};
    const entity = ${buildEntity('id')};

    await repository.save(entity);
    const found = await repository.findById(id);

    expect(found).toEqual(entity);
  });

  it('rolls back everything written inside a failed unit of work', async () => {
    const id = ${idExpr};
    const entity = ${buildEntity('id')};

    await expect(
      unitOfWork.execute(async (tx) => {
        await repository.save(entity, tx);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    const found = await repository.findById(id);
    expect(found).toBeNull();
  });
});
`;
}
