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
  } catch (e) {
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
    .action(async (projectName) => {
      try {
        await initCommand(projectName);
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
    .action(async (resourceName, fields) => {
      try {
        await generateCommand(resourceName, fields);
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
