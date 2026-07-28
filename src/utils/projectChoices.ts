import fs from 'fs-extra';
import path from 'path';
import { Framework, Orm, ProjectChoices, Validation } from '../generators/types.js';

/**
 * Reads the ProjectChoices a `nodehexagen init` run persisted under the "nodehexagen" key in
 * package.json. Falls back to dependency sniffing for projects generated before this key existed,
 * so upgrading NodeHexaGen doesn't break `gen:resource` on older projects.
 */
export async function readProjectChoices(cwd: string): Promise<ProjectChoices> {
  const packageJsonPath = path.join(cwd, 'package.json');
  if (!fs.existsSync(packageJsonPath)) {
    throw new Error('Not inside a NodeHexaGen project. "package.json" not found.');
  }

  const packageJson = await fs.readJson(packageJsonPath);

  if (packageJson.nodehexagen) {
    return packageJson.nodehexagen as ProjectChoices;
  }

  return sniffProjectChoices(packageJson);
}

function sniffProjectChoices(packageJson: { dependencies?: Record<string, string> }): ProjectChoices {
  const deps = packageJson.dependencies ?? {};

  let framework: Framework = 'Fastify';
  if (deps['express']) framework = 'Express';
  else if (deps['koa']) framework = 'Koa';

  let orm: Orm = 'None';
  if (deps['@prisma/client']) orm = 'Prisma';
  else if (deps['drizzle-orm']) orm = 'Drizzle';
  else if (deps['mongoose']) orm = 'Mongoose';

  let validation: Validation = 'None';
  if (deps['class-validator']) validation = 'ClassValidator';
  else if (deps['zod']) validation = 'Zod';

  const auth = deps['jsonwebtoken'] ? 'JWT' : 'None';

  return { framework, orm, validation, auth };
}
