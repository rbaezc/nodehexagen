import fs from 'fs-extra';
import path from 'path';
import chalk from 'chalk';
import inquirer from 'inquirer';
import { execSync } from 'child_process';

import { ProjectChoices } from '../generators/types.js';
import { buildPackageJson } from '../generators/packageJson.js';
import { buildEnvSchema } from '../generators/env.js';
import { buildLoggerModule } from '../generators/logger.js';
import { paginationTypesContent, parsePaginationContent } from '../generators/pagination.js';
import { buildIndexTs } from '../generators/entryPoint.js';
import { buildRoutesIndex } from '../generators/routes.js';
import { buildErrorHandler, asyncHandlerContent } from '../generators/errorHandler.js';
import { buildContainer } from '../generators/container.js';
import { unitOfWorkPortContent, buildUnitOfWorkAdapter } from '../generators/unitOfWork.js';
import {
  authPortContent,
  unauthorizedExceptionContent,
  forbiddenExceptionContent,
  authenticatedUserTypeContent,
  jwtAuthAdapterContent,
  buildAuthMiddleware,
  buildAuthorizeMiddleware,
} from '../generators/auth.js';
import {
  userEntityContent,
  userRepositoryPortContent,
  inMemoryUserRepositoryContent,
  buildUserRepository,
  userOrmSchemaAddition,
  buildAuthDto,
  authUseCasesContent,
  buildAuthController,
} from '../generators/userAuth.js';
import {
  idempotencyStorePortContent,
  inMemoryIdempotencyStoreContent,
  idempotencyConfigContent,
  buildIdempotencyMiddleware,
} from '../generators/idempotency.js';
import { buildReadinessCheck } from '../generators/health.js';
import { buildIntegrationTestSetup, integrationJestConfigContent } from '../generators/integrationTests.js';
import {
  gitignoreContent,
  buildEnvFiles,
  buildDockerfile,
  dockerIgnoreContent,
  buildDockerCompose,
  prettierrcContent,
  eslintConfigContent,
  jestConfigContent,
  buildGeneratedProjectCi,
  domainExceptionContent,
  koaShimsContent,
  koaAugmentContent,
} from '../generators/projectFiles.js';

export interface InitPresets {
  framework?: string;
  orm?: string;
  validation?: string;
  auth?: string;
}

const VALID: Record<keyof ProjectChoices, string[]> = {
  framework: ['Fastify', 'Express', 'Koa'],
  orm: ['Prisma', 'Drizzle', 'Mongoose', 'None'],
  validation: ['Zod', 'ClassValidator', 'None'],
  auth: ['JWT', 'None'],
};

const PROMPTS: Record<keyof ProjectChoices, object> = {
  framework: {
    type: 'list',
    name: 'framework',
    message: 'Select your Application Framework:',
    choices: [
      { name: 'Fastify (Recommended - High Performance)', value: 'Fastify' },
      { name: 'Express', value: 'Express' },
      { name: 'Koa', value: 'Koa' },
    ],
    default: 'Fastify',
  },
  orm: {
    type: 'list',
    name: 'orm',
    message: 'Select your Database ORM / Driver for the Infrastructure Layer:',
    choices: [
      { name: 'Prisma (Default - Enterprise Ready)', value: 'Prisma' },
      { name: 'Drizzle (High Performance)', value: 'Drizzle' },
      { name: 'Mongoose (MongoDB)', value: 'Mongoose' },
      { name: "Custom / None (I'll implement my own Adapters)", value: 'None' },
    ],
    default: 'Prisma',
  },
  validation: {
    type: 'list',
    name: 'validation',
    message: 'Select your validation library for DTOs:',
    choices: [
      { name: 'Zod (Recommended - lightweight, TS-first)', value: 'Zod' },
      { name: 'class-validator + class-transformer (decorator-based)', value: 'ClassValidator' },
      { name: 'None (I will validate manually)', value: 'None' },
    ],
    default: 'Zod',
  },
  auth: {
    type: 'list',
    name: 'auth',
    message: 'Include Auth scaffolding (JWT)?',
    choices: [
      { name: 'JWT (adds an auth port, adapter, and middleware)', value: 'JWT' },
      { name: "None (I'll add my own auth later)", value: 'None' },
    ],
    default: 'None',
  },
};

export async function initCommand(projectName: string, presets: InitPresets = {}) {
  console.log(chalk.cyan(`\n🛡️  Initializing Hexagonal Node.js project: ${chalk.bold(projectName)}`));

  const targetDir = path.resolve(process.cwd(), projectName);

  if (fs.existsSync(targetDir)) {
    throw new Error(`Directory ${projectName} already exists!`);
  }

  const preset: Partial<ProjectChoices> = {};
  for (const key of Object.keys(VALID) as (keyof ProjectChoices)[]) {
    const value = presets[key];
    if (value === undefined) continue;
    if (!VALID[key].includes(value)) {
      throw new Error(`Invalid --${key} "${value}". Expected one of: ${VALID[key].join(', ')}`);
    }
    (preset as Record<string, string>)[key] = value;
  }

  const questions = (Object.keys(PROMPTS) as (keyof ProjectChoices)[])
    .filter((key) => preset[key] === undefined)
    .map((key) => PROMPTS[key]);

  const answers =
    questions.length > 0
      ? await inquirer.prompt<Partial<ProjectChoices>>(questions as Parameters<typeof inquirer.prompt>[0])
      : {};
  const choices = { ...answers, ...preset } as ProjectChoices;

  const { framework, orm, validation, auth } = choices;

  console.log(
    chalk.blue(
      `\nScaffolding project structure for ${framework} + ${orm} + ${validation} validation${auth === 'JWT' ? ' + JWT auth' : ''}...`,
    ),
  );

  const directories = [
    'src/domain/entities',
    'src/domain/exceptions',
    'src/domain/repositories',
    'src/domain/ports',
    'src/domain/shared',
    'src/application/usecases',
    'src/application/dtos',
    'src/infrastructure/config',
    'src/infrastructure/logging',
    'src/infrastructure/health',
    'src/infrastructure/database',
    'src/infrastructure/http/controllers',
    'src/infrastructure/http/middlewares',
    'src/infrastructure/http/routes',
    'src/infrastructure/di',
    'tests/unit',
    'tests/integration',
  ];
  if (auth === 'JWT') directories.push('src/infrastructure/security');

  for (const dir of directories) {
    await fs.ensureDir(path.join(targetDir, dir));
  }

  // package.json (persists `choices` under the "nodehexagen" key so `gen:resource` can read back
  // exactly what was chosen here instead of re-guessing it from installed dependencies later)
  const packageJson = { ...buildPackageJson(projectName, choices), nodehexagen: choices };
  await fs.writeJson(path.join(targetDir, 'package.json'), packageJson, { spaces: 2 });

  // tsconfig.json
  const tsconfig: Record<string, unknown> = {
    compilerOptions: {
      target: 'es2022',
      module: 'NodeNext',
      moduleResolution: 'NodeNext',
      outDir: './dist',
      rootDir: './src',
      strict: true,
      esModuleInterop: true,
      skipLibCheck: true,
      forceConsistentCasingInFileNames: true,
      resolveJsonModule: true,
      ...(validation === 'ClassValidator' ? { experimentalDecorators: true, emitDecoratorMetadata: true } : {}),
    },
    include: ['src/**/*'],
    exclude: ['node_modules', 'dist', '**/*.test.ts'],
  };
  await fs.writeJson(path.join(targetDir, 'tsconfig.json'), tsconfig, { spaces: 2 });

  // jest.config.ts
  await fs.writeFile(path.join(targetDir, 'jest.config.ts'), jestConfigContent);

  // Integration tests (testcontainers-backed real DB), only when there's a DB to test against
  const integrationSetup = buildIntegrationTestSetup(orm);
  if (integrationSetup) {
    await fs.writeFile(path.join(targetDir, 'jest.integration.config.ts'), integrationJestConfigContent);
    await fs.writeFile(
      path.join(targetDir, 'tests/integration/containerSetup.ts'),
      integrationSetup.containerSetupContent,
    );
    await fs.writeFile(path.join(targetDir, 'tests/integration/globalSetup.ts'), integrationSetup.globalSetupContent);
    await fs.writeFile(
      path.join(targetDir, 'tests/integration/globalTeardown.ts'),
      integrationSetup.globalTeardownContent,
    );
  }

  // Fail-fast env validation (must exist before anything that imports it, e.g. the JWT adapter
  // or index.ts, references src/infrastructure/config/env.js)
  await fs.writeFile(path.join(targetDir, 'src/infrastructure/config/env.ts'), buildEnvSchema(choices));

  // Structured logger shared by all three frameworks
  await fs.writeFile(path.join(targetDir, 'src/infrastructure/logging/logger.ts'), buildLoggerModule());

  // Pagination contract (domain) + query-string parsing helper (http), shared by every resource's
  // findAll/list endpoint that gen:resource generates from here on
  await fs.writeFile(path.join(targetDir, 'src/domain/shared/Pagination.ts'), paginationTypesContent);
  await fs.writeFile(path.join(targetDir, 'src/infrastructure/http/pagination.ts'), parsePaginationContent);

  // Idempotency: generic infrastructure (not tied to ORM/auth), opted into per-resource via
  // gen:resource --idempotent
  await fs.writeFile(path.join(targetDir, 'src/domain/ports/IIdempotencyStore.ts'), idempotencyStorePortContent);
  await fs.writeFile(
    path.join(targetDir, 'src/infrastructure/database/InMemoryIdempotencyStore.ts'),
    inMemoryIdempotencyStoreContent,
  );
  await fs.writeFile(path.join(targetDir, 'src/infrastructure/config/idempotency.ts'), idempotencyConfigContent);
  await fs.writeFile(
    path.join(targetDir, 'src/infrastructure/http/middlewares/idempotencyMiddleware.ts'),
    buildIdempotencyMiddleware(framework),
  );

  // src/index.ts
  await fs.writeFile(path.join(targetDir, 'src/index.ts'), buildIndexTs(choices));

  if (framework === 'Koa') {
    await fs.writeFile(path.join(targetDir, 'src/koa-shims.d.ts'), koaShimsContent);
    await fs.writeFile(path.join(targetDir, 'src/koa-augment.d.ts'), koaAugmentContent);
  }

  // routes
  await fs.writeFile(path.join(targetDir, 'src/infrastructure/http/routes/index.ts'), buildRoutesIndex(framework, auth));

  // error handling
  await fs.writeFile(
    path.join(targetDir, 'src/infrastructure/http/middlewares/errorHandler.ts'),
    buildErrorHandler(framework),
  );
  if (framework === 'Express') {
    await fs.writeFile(path.join(targetDir, 'src/infrastructure/http/middlewares/asyncHandler.ts'), asyncHandlerContent);
  }

  // auth: JWT primitives, RBAC middleware, and a full login/register vertical slice so a fresh
  // project can actually mint a token (with roles) end-to-end, not just verify one
  if (auth === 'JWT') {
    await fs.writeFile(
      path.join(targetDir, 'src/infrastructure/http/middlewares/authMiddleware.ts'),
      buildAuthMiddleware(framework),
    );
    await fs.writeFile(
      path.join(targetDir, 'src/infrastructure/http/middlewares/authorizeMiddleware.ts'),
      buildAuthorizeMiddleware(framework),
    );
    await fs.writeFile(path.join(targetDir, 'src/domain/ports/IAuthPort.ts'), authPortContent);
    await fs.writeFile(path.join(targetDir, 'src/domain/ports/AuthenticatedUser.ts'), authenticatedUserTypeContent);
    await fs.writeFile(path.join(targetDir, 'src/domain/exceptions/UnauthorizedException.ts'), unauthorizedExceptionContent);
    await fs.writeFile(path.join(targetDir, 'src/domain/exceptions/ForbiddenException.ts'), forbiddenExceptionContent);
    await fs.writeFile(path.join(targetDir, 'src/infrastructure/security/JwtAuthAdapter.ts'), jwtAuthAdapterContent);

    // User entity/repository (InMemory always, ORM-specific additionally when an ORM is chosen -
    // same pattern gen:resource uses for every other resource's repositories)
    await fs.writeFile(path.join(targetDir, 'src/domain/entities/User.ts'), userEntityContent);
    await fs.writeFile(path.join(targetDir, 'src/domain/repositories/IUserRepository.ts'), userRepositoryPortContent);
    await fs.writeFile(
      path.join(targetDir, 'src/infrastructure/database/InMemoryUserRepository.ts'),
      inMemoryUserRepositoryContent,
    );
    if (orm !== 'None') {
      const userRepo = buildUserRepository(orm);
      if (userRepo) {
        await fs.writeFile(path.join(targetDir, `src/infrastructure/database/${userRepo.filename}`), userRepo.content);
        if (userRepo.extraFiles) {
          for (const [filename, content] of Object.entries(userRepo.extraFiles)) {
            await fs.writeFile(path.join(targetDir, `src/infrastructure/database/${filename}`), content);
          }
        }
      }
    }

    await fs.writeFile(path.join(targetDir, 'src/application/dtos/AuthDto.ts'), buildAuthDto(validation));
    await fs.ensureDir(path.join(targetDir, 'src/application/usecases/auth'));
    await fs.writeFile(path.join(targetDir, 'src/application/usecases/auth/AuthUseCases.ts'), authUseCasesContent);
    await fs.writeFile(
      path.join(targetDir, 'src/infrastructure/http/controllers/AuthController.ts'),
      buildAuthController(framework, validation),
    );
  }

  // Unit of Work
  if (orm !== 'None') {
    await fs.writeFile(path.join(targetDir, 'src/domain/ports/IUnitOfWork.ts'), unitOfWorkPortContent);
    const uow = buildUnitOfWorkAdapter(orm);
    if (uow) {
      await fs.writeFile(path.join(targetDir, `src/infrastructure/database/${uow.filename}`), uow.content);
      if (uow.extraFiles) {
        for (const [filename, content] of Object.entries(uow.extraFiles)) {
          await fs.writeFile(path.join(targetDir, `src/infrastructure/database/${filename}`), content);
        }
      }
    }
  }

  // Readiness check (GET /ready): pings the DB the ORM adapter above just wired up, or always
  // true for orm === 'None'
  await fs.writeFile(path.join(targetDir, 'src/infrastructure/health/readiness.ts'), buildReadinessCheck(orm));

  // DI container
  await fs.writeFile(path.join(targetDir, 'src/infrastructure/di/container.ts'), buildContainer(choices));

  // --- ORM Out-of-the-box Files ---
  if (orm === 'Prisma') {
    const prismaSchema = `generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}
`;
    await fs.ensureDir(path.join(targetDir, 'prisma'));
    await fs.writeFile(path.join(targetDir, 'prisma/schema.prisma'), prismaSchema);
  } else if (orm === 'Drizzle') {
    const drizzleConfig = `import { defineConfig } from 'drizzle-kit';
export default defineConfig({
  schema: './src/infrastructure/database/schema.ts',
  out: './drizzle',
  driver: 'pg',
  dbCredentials: {
    connectionString: process.env.DATABASE_URL!,
  },
  verbose: true,
  strict: true,
});
`;
    await fs.writeFile(path.join(targetDir, 'drizzle.config.ts'), drizzleConfig);
    const schemaFile = `import { pgTable, text, integer, boolean, uuid } from 'drizzle-orm/pg-core'; // eslint-disable-line @typescript-eslint/no-unused-vars\n\n// Add tables here\n`;
    await fs.writeFile(path.join(targetDir, 'src/infrastructure/database/schema.ts'), schemaFile);
  } else if (orm === 'Mongoose') {
    const mongooseConfig = `import mongoose from 'mongoose';

export const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGO_URI || 'mongodb://localhost:27017/hexagon_db');
    console.log(\`MongoDB Connected: \${conn.connection.host}\`);
  } catch (error: any) {
    console.error(\`Error: \${error.message}\`);
    process.exit(1);
  }
};
`;
    await fs.writeFile(path.join(targetDir, 'src/infrastructure/database/mongoose.ts'), mongooseConfig);
  }

  // User model/table for auth (appended once the schema files above exist to append to)
  if (auth === 'JWT') {
    const userSchemaAddition = userOrmSchemaAddition(orm);
    if (userSchemaAddition) {
      if (orm === 'Prisma') {
        await fs.appendFile(path.join(targetDir, 'prisma/schema.prisma'), userSchemaAddition);
      } else if (orm === 'Drizzle') {
        await fs.appendFile(path.join(targetDir, 'src/infrastructure/database/schema.ts'), userSchemaAddition);
      }
    }
  }

  // .env / .env.example
  const { env, example } = buildEnvFiles(choices);
  await fs.writeFile(path.join(targetDir, '.env'), env);
  await fs.writeFile(path.join(targetDir, '.env.example'), example);

  // .gitignore
  await fs.writeFile(path.join(targetDir, '.gitignore'), gitignoreContent);

  // Dockerization
  await fs.writeFile(path.join(targetDir, 'Dockerfile'), buildDockerfile());
  await fs.writeFile(path.join(targetDir, '.dockerignore'), dockerIgnoreContent);
  await fs.writeFile(path.join(targetDir, 'docker-compose.yml'), buildDockerCompose(orm));

  // Prettier & ESLint
  await fs.writeFile(path.join(targetDir, '.prettierrc'), prettierrcContent);
  await fs.writeFile(path.join(targetDir, 'eslint.config.js'), eslintConfigContent);

  // Domain exception
  await fs.writeFile(path.join(targetDir, 'src/domain/exceptions/DomainException.ts'), domainExceptionContent);

  // CI for the generated project
  await fs.ensureDir(path.join(targetDir, '.github/workflows'));
  await fs.writeFile(path.join(targetDir, '.github/workflows/ci.yml'), buildGeneratedProjectCi(integrationSetup !== null));

  // Install dependencies
  console.log(chalk.blue(`\nInstalling dependencies...`));
  try {
    execSync('npm install', { cwd: targetDir, stdio: 'inherit' });
  } catch {
    console.warn(chalk.yellow(`\nFailed to automatically install dependencies. You can run 'npm install' inside the '${projectName}' directory.`));
  }

  console.log(chalk.green(`\n✅ Project ${projectName} successfully initialized!`));
  console.log(chalk.white(`\nNext steps:`));
  console.log(chalk.cyan(`  cd ${projectName}`));
  console.log(chalk.cyan(`  npm run dev`));
  console.log(chalk.white(`\nTo generate a resource:`));
  console.log(chalk.cyan(`  npx nodehexagen gen:resource ${auth === 'JWT' ? 'Product name:string price:number' : 'User name:string email:string'}`));

  if (orm !== 'None') {
    console.log(
      chalk.gray(
        `\nℹ️  Repositories accept an optional ctx (transaction handle) on every method. Run a multi-repository operation atomically via: unitOfWork.execute(async (tx) => { await repoA.save(x, tx); await repoB.save(y, tx); });`,
      ),
    );
  }
  if (auth === 'JWT') {
    console.log(
      chalk.gray(
        `\nℹ️  Auth scaffolding already registered a User entity/repository and POST /auth/register, POST /auth/login. Avoid running 'gen:resource User ...' in this project - it would collide with that entity. Protect a resource's routes with 'gen:resource <Name> ... --protect --roles admin'.`,
      ),
    );
  } else {
    console.log(chalk.gray(`\nℹ️  No auth scaffolding was generated. Re-run 'init' in a fresh project, or wire IAuthPort/JwtAuthAdapter manually, if you need it later.`));
  }
}
