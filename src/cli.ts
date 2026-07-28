#!/usr/bin/env node

import { Command } from 'commander';
import chalk from 'chalk';
import fs from 'fs-extra';
import path from 'path';
import { fileURLToPath } from 'url';
import { initCommand } from './commands/init';
import { generateCommand } from './commands/generate';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function main() {
  const program = new Command();

  let version = '0.1.0';
  try {
    const packageJsonPath = path.resolve(__dirname, '../package.json');
    if (fs.existsSync(packageJsonPath)) {
      const packageJson = await fs.readJson(packageJsonPath);
      version = packageJson.version;
    }
  } catch {
    // Ignore version read error
  }

  program
    .name('nodehexagen')
    .description('Enterprise-Grade Hexagonal Architecture Scaffolding for Node.js')
    .version(version);

  program
    .command('init')
    .description('Initialize a new Node.js Hexagonal Architecture project')
    .argument('<project-name>', 'Name of the project')
    .option('--framework <framework>', 'Fastify | Express | Koa')
    .option('--orm <orm>', 'Prisma | Drizzle | Mongoose | None')
    .option('--validation <validation>', 'Zod | ClassValidator | None')
    .option('--auth <auth>', 'JWT | None')
    .action(async (projectName, options) => {
      try {
        await initCommand(projectName, options);
      } catch (error: any) {
        console.error(chalk.red(`\nError during initialization: ${error.message}`));
        process.exit(1);
      }
    });

  program
    .command('gen:resource')
    .description('Generate a new Hexagonal vertical slice (Resource)')
    .argument('<resource-name>', 'Name of the resource (e.g. User, Product)')
    .argument('[fields...]', 'Fields for the domain entity (e.g. name:string price:number)')
    .option('--protect', 'Require a valid JWT (and, with --roles, specific roles) to hit this resource\'s routes')
    .option('--roles <roles>', 'Comma-separated roles required when --protect is set (e.g. admin,editor)')
    .option('--idempotent', 'Cache the response of this resource\'s POST (create) route by Idempotency-Key header')
    .action(async (resourceName, fields, options) => {
      try {
        const roles = options.roles ? String(options.roles).split(',').map((r: string) => r.trim()).filter(Boolean) : [];
        await generateCommand(resourceName, fields, {
          protect: Boolean(options.protect),
          roles,
          idempotent: Boolean(options.idempotent),
        });
      } catch (error: any) {
        console.error(chalk.red(`\nError during generation: ${error.message}`));
        process.exit(1);
      }
    });

  await program.parseAsync(process.argv);
}

main().catch((err) => {
  console.error(chalk.red('Fatal error:'), err);
  process.exit(1);
});
