import { ProjectChoices } from './types.js';
import { securityDependencies } from './entryPoint.js';
import { buildIntegrationTestSetup } from './integrationTests.js';

export function buildPackageJson(projectName: string, choices: ProjectChoices) {
  const { framework, orm, validation, auth } = choices;

  const dependencies: Record<string, string> = {
    dotenv: '^16.4.5',
    awilix: '^10.0.2',
    // Always present: backs the fail-fast env validation in src/infrastructure/config/env.ts,
    // independent of whichever DTO validation library the user picked (or none).
    zod: '^3.23.8',
    // Structured logging shared by all three frameworks (src/infrastructure/logging/logger.ts).
    pino: '^9.2.0',
  };
  const devDependencies: Record<string, string> = {
    typescript: '^5.4.5',
    '@types/node': '^20.12.7',
    'ts-node-dev': '^2.0.0',
    jest: '^29.7.0',
    'ts-jest': '^29.1.2',
    '@types/jest': '^29.5.12',
    eslint: '^9.9.0',
    '@typescript-eslint/parser': '^8.18.0',
    '@typescript-eslint/eslint-plugin': '^8.18.0',
    prettier: '^3.2.5',
    'pino-pretty': '^11.2.1',
  };

  if (framework === 'Fastify') {
    dependencies['fastify'] = '^4.26.2';
    dependencies['@fastify/swagger'] = '^8.14.0';
    dependencies['@fastify/swagger-ui'] = '^3.0.0';
  } else if (framework === 'Express') {
    dependencies['express'] = '^4.19.2';
    dependencies['pino-http'] = '^10.1.0';
    devDependencies['@types/express'] = '^4.17.21';
    devDependencies['@types/cors'] = '^2.8.17';
  } else if (framework === 'Koa') {
    dependencies['koa'] = '^2.15.3';
    dependencies['koa-router'] = '^12.0.1';
    dependencies['koa-bodyparser'] = '^4.4.1';
    dependencies['koa-pino-logger'] = '^4.0.0';
    devDependencies['@types/koa'] = '^2.15.0';
    devDependencies['@types/koa-router'] = '^7.4.8';
    devDependencies['@types/koa-bodyparser'] = '^4.3.12';
  }
  Object.assign(dependencies, securityDependencies(framework));

  if (orm === 'Prisma') {
    dependencies['@prisma/client'] = '^5.13.0';
    devDependencies['prisma'] = '^5.13.0';
  } else if (orm === 'Drizzle') {
    dependencies['drizzle-orm'] = '^0.30.10';
    dependencies['postgres'] = '^3.4.4';
    devDependencies['drizzle-kit'] = '^0.20.17';
  } else if (orm === 'Mongoose') {
    dependencies['mongoose'] = '^8.3.2';
  }

  const integrationSetup = buildIntegrationTestSetup(orm);
  if (integrationSetup) {
    Object.assign(devDependencies, integrationSetup.dependencies);
  }

  if (validation === 'ClassValidator') {
    dependencies['class-validator'] = '^0.14.1';
    dependencies['class-transformer'] = '^0.5.1';
    dependencies['reflect-metadata'] = '^0.2.2';
  }

  if (auth === 'JWT') {
    dependencies['jsonwebtoken'] = '^9.0.2';
    devDependencies['@types/jsonwebtoken'] = '^9.0.6';
    // Pure-JS bcrypt: avoids native-addon compilation issues across platforms for generated projects.
    dependencies['bcryptjs'] = '^2.4.3';
    devDependencies['@types/bcryptjs'] = '^2.4.6';
  }

  return {
    name: projectName.toLowerCase().replace(/\s+/g, '-'),
    version: '1.0.0',
    description: 'Hexagonal Architecture Node.js Application',
    main: 'dist/index.js',
    type: 'module',
    scripts: {
      build: 'tsc',
      start: 'node dist/index.js',
      dev: 'ts-node-dev --respawn src/index.ts',
      test: 'jest',
      ...(integrationSetup
        ? {
            'test:unit': 'jest',
            'test:integration': 'jest --config jest.integration.config.ts',
          }
        : {}),
      lint: 'eslint .',
      format: 'prettier --write "src/**/*.ts"',
    },
    dependencies,
    devDependencies,
  };
}
