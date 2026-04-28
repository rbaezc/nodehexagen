import fs from 'fs-extra';
import path from 'path';
import chalk from 'chalk';
import inquirer from 'inquirer';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export async function initCommand(projectName: string) {
  console.log(chalk.cyan(`\n🛡️  Initializing Hexagonal Node.js project: ${chalk.bold(projectName)}`));

  const targetDir = path.resolve(process.cwd(), projectName);

  if (fs.existsSync(targetDir)) {
    throw new Error(`Directory ${projectName} already exists!`);
  }

  const { framework, orm } = await inquirer.prompt([
    {
      type: 'list',
      name: 'framework',
      message: 'Select your Application Framework:',
      choices: [
        { name: 'Fastify (Recommended - High Performance)', value: 'Fastify' },
        { name: 'Express', value: 'Express' },
        { name: 'Koa', value: 'Koa' }
      ],
      default: 'Fastify',
    },
    {
      type: 'list',
      name: 'orm',
      message: 'Select your Database ORM / Driver for the Infrastructure Layer:',
      choices: [
        { name: 'Prisma (Default - Enterprise Ready)', value: 'Prisma' },
        { name: 'Drizzle (High Performance)', value: 'Drizzle' },
        { name: 'Mongoose (MongoDB)', value: 'Mongoose' },
        { name: "Custom / None (I'll implement my own Adapters)", value: 'None' }
      ],
      default: 'Prisma',
    }
  ]);

  console.log(chalk.blue(`\nScaffolding project structure for ${framework} + ${orm}...`));

  // Create base directories
  const directories = [
    'src/domain/entities',
    'src/domain/exceptions',
    'src/domain/repositories',
    'src/application/usecases',
    'src/application/dtos',
    'src/infrastructure/config',
    'src/infrastructure/database',
    'src/infrastructure/http/controllers',
    'src/infrastructure/http/middlewares',
    'src/infrastructure/http/routes',
    'src/infrastructure/di', // Dependency Injection
    'tests/unit',
    'tests/integration',
  ];

  for (const dir of directories) {
    await fs.ensureDir(path.join(targetDir, dir));
  }

  // Generate package.json
  const packageJson = {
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
      lint: 'eslint . --ext .ts',
      format: 'prettier --write "src/**/*.ts"',
    },
    dependencies: {
      dotenv: '^16.4.5',
      awilix: '^10.0.2',
    } as Record<string, string>,
    devDependencies: {
      typescript: '^5.4.5',
      '@types/node': '^20.12.7',
      'ts-node-dev': '^2.0.0',
      jest: '^29.7.0',
      'ts-jest': '^29.1.2',
      '@types/jest': '^29.5.12',
      eslint: '^8.57.0',
      prettier: '^3.2.5',
    } as Record<string, string>,
  };

  // Add framework specific dependencies
  if (framework === 'Fastify') {
    packageJson.dependencies['fastify'] = '^4.26.2';
    packageJson.dependencies['@fastify/cors'] = '^9.0.1';
    packageJson.dependencies['@fastify/swagger'] = '^8.14.0';
    packageJson.dependencies['@fastify/swagger-ui'] = '^3.0.0';
  } else if (framework === 'Express') {
    packageJson.dependencies['express'] = '^4.19.2';
    packageJson.dependencies['cors'] = '^2.8.5';
    packageJson.devDependencies['@types/express'] = '^4.17.21';
    packageJson.devDependencies['@types/cors'] = '^2.8.17';
  } else if (framework === 'Koa') {
    packageJson.dependencies['koa'] = '^2.15.3';
    packageJson.dependencies['koa-router'] = '^12.0.1';
    packageJson.dependencies['koa-bodyparser'] = '^4.4.1';
    packageJson.devDependencies['@types/koa'] = '^2.15.0';
    packageJson.devDependencies['@types/koa-router'] = '^7.4.8';
    packageJson.devDependencies['@types/koa-bodyparser'] = '^4.3.12';
  }

  // Add ORM specific dependencies
  if (orm === 'Prisma') {
    packageJson.dependencies['@prisma/client'] = '^5.13.0';
    packageJson.devDependencies['prisma'] = '^5.13.0';
  } else if (orm === 'Drizzle') {
    packageJson.dependencies['drizzle-orm'] = '^0.30.10';
    packageJson.dependencies['postgres'] = '^3.4.4';
    packageJson.devDependencies['drizzle-kit'] = '^0.20.17';
  } else if (orm === 'Mongoose') {
    packageJson.dependencies['mongoose'] = '^8.3.2';
  }

  await fs.writeJson(path.join(targetDir, 'package.json'), packageJson, { spaces: 2 });

  // Add tsconfig.json
  const tsconfig = {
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
    },
    include: ['src/**/*'],
    exclude: ['node_modules', 'dist', '**/*.test.ts'],
  };
  await fs.writeJson(path.join(targetDir, 'tsconfig.json'), tsconfig, { spaces: 2 });

  // Generate entry point (src/index.ts) based on framework
  let indexContent = `import 'dotenv/config';\n`;
  if (framework === 'Fastify') {
    indexContent += `
import Fastify from 'fastify';

const server = Fastify({ logger: true });

server.get('/health', async () => {
  return { status: 'ok', architecture: 'hexagonal' };
});

const start = async () => {
  try {
    await server.listen({ port: process.env.PORT ? parseInt(process.env.PORT) : 3000, host: '0.0.0.0' });
  } catch (err) {
    server.log.error(err);
    process.exit(1);
  }
};

start();
`;
  } else if (framework === 'Express') {
    indexContent += `
import express from 'express';
import cors from 'cors';

const app = express();
app.use(cors());
app.use(express.json());

app.get('/health', (req, res) => {
  res.json({ status: 'ok', architecture: 'hexagonal' });
});

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(\`Server listening on port \${port}\`);
});
`;
  } else if (framework === 'Koa') {
    indexContent += `
import Koa from 'koa';
import Router from 'koa-router';
import bodyParser from 'koa-bodyparser';

const app = new Koa();
const router = new Router();

app.use(bodyParser());

router.get('/health', (ctx) => {
  ctx.body = { status: 'ok', architecture: 'hexagonal' };
});

app.use(router.routes());
app.use(router.allowedMethods());

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(\`Server listening on port \${port}\`);
});
`;
  }

  await fs.writeFile(path.join(targetDir, 'src/index.ts'), indexContent);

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
    await fs.writeFile(path.join(targetDir, '.env'), 'DATABASE_URL="postgresql://admin:password@localhost:5432/hexagon_db?schema=public"\\nPORT=3000\\n');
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
    const schemaFile = `import { pgTable, text, uuid } from 'drizzle-orm/pg-core';\\n\\n// Add tables here\\n`;
    await fs.writeFile(path.join(targetDir, 'src/infrastructure/database/schema.ts'), schemaFile);
    await fs.writeFile(path.join(targetDir, '.env'), 'DATABASE_URL="postgresql://admin:password@localhost:5432/hexagon_db"\\nPORT=3000\\n');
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
    await fs.writeFile(path.join(targetDir, '.env'), 'MONGO_URI="mongodb://localhost:27017/hexagon_db"\\nPORT=3000\\n');
  } else {
    await fs.writeFile(path.join(targetDir, '.env'), 'PORT=3000\\n');
  }

  // --- Enterprise Out-of-the-box Files ---

  // Dockerfile
  const dockerfile = `FROM node:20-alpine AS builder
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
  await fs.writeFile(path.join(targetDir, 'Dockerfile'), dockerfile);

  const dockerIgnore = `node_modules
dist
.env
Dockerfile
docker-compose.yml
`;
  await fs.writeFile(path.join(targetDir, '.dockerignore'), dockerIgnore);

  // docker-compose.yml
  const dockerCompose = `version: '3.8'
services:
  api:
    build: .
    ports:
      - "3000:3000"
    environment:
      - PORT=3000
      - NODE_ENV=development
    depends_on:
      - db
    volumes:
      - .:/app
      - /app/node_modules

  db:
    image: postgres:15-alpine
    environment:
      POSTGRES_USER: admin
      POSTGRES_PASSWORD: password
      POSTGRES_DB: hexagon_db
    ports:
      - "5432:5432"
    volumes:
      - postgres_data:/var/lib/postgresql/data

volumes:
  postgres_data:
`;
  await fs.writeFile(path.join(targetDir, 'docker-compose.yml'), dockerCompose);

  // Prettier & ESLint
  const prettierrc = `{
  "semi": true,
  "trailingComma": "all",
  "singleQuote": true,
  "printWidth": 120,
  "tabWidth": 2
}
`;
  await fs.writeFile(path.join(targetDir, '.prettierrc'), prettierrc);

  const eslintrc = `{
  "env": {
    "node": true,
    "es2021": true,
    "jest": true
  },
  "extends": [
    "eslint:recommended",
    "plugin:@typescript-eslint/recommended"
  ],
  "parser": "@typescript-eslint/parser",
  "parserOptions": {
    "ecmaVersion": "latest",
    "sourceType": "module"
  },
  "plugins": [
    "@typescript-eslint"
  ],
  "rules": {
    "@typescript-eslint/no-explicit-any": "off"
  }
}
`;
  await fs.writeFile(path.join(targetDir, '.eslintrc.json'), eslintrc);

  // Exception Handling & DI Base
  const domainException = `export class DomainException extends Error {
  constructor(public readonly message: string, public readonly statusCode: number = 400) {
    super(message);
    this.name = 'DomainException';
  }
}
`;
  await fs.writeFile(path.join(targetDir, 'src/domain/exceptions/DomainException.ts'), domainException);

  const diContainer = `import { createContainer, InjectionMode } from 'awilix';

// Interface that describes the container's registered dependencies
export interface ICradle {
  // Add dependencies here
}

export const container = createContainer<ICradle>({
  injectionMode: InjectionMode.CLASSIC,
});

export function registerDependencies() {
  // Register Repositories, UseCases, and Controllers here
  // e.g. container.register({ ... })
}
`;
  await fs.writeFile(path.join(targetDir, 'src/infrastructure/di/container.ts'), diContainer);

  // Install dependencies
  console.log(chalk.blue(`\nInstalling dependencies...`));
  try {
    execSync('npm install', { cwd: targetDir, stdio: 'inherit' });
  } catch (e) {
    console.warn(chalk.yellow(`\nFailed to automatically install dependencies. You can run 'npm install' inside the '${projectName}' directory.`));
  }

  console.log(chalk.green(`\n✅ Project ${projectName} successfully initialized!`));
  console.log(chalk.white(`\nNext steps:`));
  console.log(chalk.cyan(`  cd ${projectName}`));
  console.log(chalk.cyan(`  npm run dev`));
  console.log(chalk.white(`\nTo generate a resource:`));
  console.log(chalk.cyan(`  npx nodehexagen gen:resource User name:string email:string`));
}
