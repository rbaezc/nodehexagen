import fs from 'fs-extra';
import path from 'path';
import chalk from 'chalk';
import Handlebars from 'handlebars';

export async function generateCommand(resourceName: string, fields: string[]) {
  const cwd = process.cwd();
  const packageJsonPath = path.join(cwd, 'package.json');

  if (!fs.existsSync(packageJsonPath)) {
    throw new Error('Not inside a NodeHexaGen project. "package.json" not found.');
  }

  const packageJson = await fs.readJson(packageJsonPath);
  
  let framework = 'Fastify';
  if (packageJson.dependencies['express']) framework = 'Express';
  else if (packageJson.dependencies['koa']) framework = 'Koa';

  let orm = 'None';
  if (packageJson.dependencies['@prisma/client']) orm = 'Prisma';
  else if (packageJson.dependencies['drizzle-orm']) orm = 'Drizzle';
  else if (packageJson.dependencies['mongoose']) orm = 'Mongoose';

  console.log(chalk.blue(`\nGenerating vertical slice for Resource: ${chalk.bold(resourceName)} (Framework: ${framework}, ORM: ${orm})`));

  const className = resourceName.charAt(0).toUpperCase() + resourceName.slice(1);
  const camelName = resourceName.charAt(0).toLowerCase() + resourceName.slice(1);

  // Parse fields
  // e.g. name:string price:number
  const parsedFields = fields.map(f => {
    const [name, type] = f.split(':');
    return { name, type: type || 'string' };
  });

  const templateContext = {
    className,
    camelName,
    fields: parsedFields,
  };

  // 1. Domain Entity
  const entityContent = `export class ${className} {
  constructor(
    public readonly id: string,
${parsedFields.map(f => `    public ${f.name}: ${f.type},`).join('\n')}
  ) {}

  // Domain logic methods can be added here
}
`;
  await fs.ensureDir(path.join(cwd, 'src/domain/entities'));
  await fs.writeFile(path.join(cwd, `src/domain/entities/${className}.ts`), entityContent);

  // 2. Repository Interface (Port)
  const repoPortContent = `import { ${className} } from '../entities/${className}.js';

export interface I${className}Repository {
  findById(id: string): Promise<${className} | null>;
  save(entity: ${className}): Promise<void>;
  findAll(): Promise<${className}[]>;
}
`;
  await fs.ensureDir(path.join(cwd, 'src/domain/repositories'));
  await fs.writeFile(path.join(cwd, `src/domain/repositories/I${className}Repository.ts`), repoPortContent);

  // 2.5 Infrastructure Repository Implementation
  let repositoryContent = '';
  let repoFilename = `InMemory${className}Repository.ts`;
  let classPrefix = 'InMemory';
  
  if (orm === 'Prisma') {
    classPrefix = 'Prisma';
    repoFilename = `Prisma${className}Repository.ts`;
    repositoryContent = `import { PrismaClient } from '@prisma/client';
import { ${className} } from '../../domain/entities/${className}.js';
import { I${className}Repository } from '../../domain/repositories/I${className}Repository.js';

const prisma = new PrismaClient();

export class Prisma${className}Repository implements I${className}Repository {
  async findById(id: string): Promise<${className} | null> {
    const data = await prisma.${camelName}.findUnique({ where: { id } });
    if (!data) return null;
    return new ${className}(
      data.id,
${parsedFields.map(f => `      data.${f.name},`).join('\n')}
    );
  }

  async save(entity: ${className}): Promise<void> {
    await prisma.${camelName}.upsert({
      where: { id: entity.id },
      update: {
${parsedFields.map(f => `        ${f.name}: entity.${f.name},`).join('\n')}
      },
      create: {
        id: entity.id,
${parsedFields.map(f => `        ${f.name}: entity.${f.name},`).join('\n')}
      }
    });
  }

  async findAll(): Promise<${className}[]> {
    const records = await prisma.${camelName}.findMany();
    return records.map(data => new ${className}(
      data.id,
${parsedFields.map(f => `      data.${f.name},`).join('\n')}
    ));
  }
}
`;
    // Update schema.prisma
    const prismaSchemaPath = path.join(cwd, 'prisma/schema.prisma');
    if (fs.existsSync(prismaSchemaPath)) {
      const modelString = `\nmodel ${className} {\n  id String @id @default(uuid())\n${parsedFields.map(f => `  ${f.name} ${f.type === 'string' ? 'String' : f.type === 'number' ? 'Float' : 'String'}`).join('\n')}\n}\n`;
      await fs.appendFile(prismaSchemaPath, modelString);
    }
  } else if (orm === 'Drizzle') {
    classPrefix = 'Drizzle';
    repoFilename = `Drizzle${className}Repository.ts`;
    // Note: in a real implementation we would import the DB connection, this is a simplified scaffolding
    repositoryContent = `import { eq } from 'drizzle-orm';
import { ${className} } from '../../domain/entities/${className}.js';
import { I${className}Repository } from '../../domain/repositories/I${className}Repository.js';
import { ${camelName}s } from './schema.js';

export class Drizzle${className}Repository implements I${className}Repository {
  // DB injection would happen here in a real scenario
  private db: any;

  async findById(id: string): Promise<${className} | null> {
    const [data] = await this.db.select().from(${camelName}s).where(eq(${camelName}s.id, id));
    if (!data) return null;
    return new ${className}(
      data.id,
${parsedFields.map(f => `      data.${f.name},`).join('\n')}
    );
  }

  async save(entity: ${className}): Promise<void> {
    await this.db.insert(${camelName}s).values({
      id: entity.id,
${parsedFields.map(f => `      ${f.name}: entity.${f.name},`).join('\n')}
    }).onConflictDoUpdate({
      target: ${camelName}s.id,
      set: {
${parsedFields.map(f => `        ${f.name}: entity.${f.name},`).join('\n')}
      }
    });
  }

  async findAll(): Promise<${className}[]> {
    const records = await this.db.select().from(${camelName}s);
    return records.map((data: any) => new ${className}(
      data.id,
${parsedFields.map(f => `      data.${f.name},`).join('\n')}
    ));
  }
}
`;
    const drizzleSchemaPath = path.join(cwd, 'src/infrastructure/database/schema.ts');
    if (fs.existsSync(drizzleSchemaPath)) {
      const tableString = `\nexport const ${camelName}s = pgTable('${camelName}s', {\n  id: uuid('id').primaryKey(),\n${parsedFields.map(f => `  ${f.name}: text('${f.name}').notNull(),`).join('\n')}\n});\n`;
      await fs.appendFile(drizzleSchemaPath, tableString);
    }
  } else if (orm === 'Mongoose') {
    classPrefix = 'Mongoose';
    repoFilename = `Mongoose${className}Repository.ts`;
    const modelContent = `import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  _id: { type: String, required: true },
${parsedFields.map(f => `  ${f.name}: { type: ${f.type === 'string' ? 'String' : 'Number'}, required: true },`).join('\n')}
}, { _id: false });

export const ${className}Model = mongoose.model('${className}', schema);
`;
    await fs.ensureDir(path.join(cwd, 'src/infrastructure/database'));
    await fs.writeFile(path.join(cwd, `src/infrastructure/database/${className}Model.ts`), modelContent);

    repositoryContent = `import { ${className} } from '../../domain/entities/${className}.js';
import { I${className}Repository } from '../../domain/repositories/I${className}Repository.js';
import { ${className}Model } from './${className}Model.js';

export class Mongoose${className}Repository implements I${className}Repository {
  async findById(id: string): Promise<${className} | null> {
    const data = await ${className}Model.findById(id);
    if (!data) return null;
    return new ${className}(
      data._id,
${parsedFields.map(f => `      data.${f.name},`).join('\n')}
    );
  }

  async save(entity: ${className}): Promise<void> {
    await ${className}Model.findByIdAndUpdate(
      entity.id,
      {
        _id: entity.id,
${parsedFields.map(f => `        ${f.name}: entity.${f.name},`).join('\n')}
      },
      { upsert: true, new: true }
    );
  }

  async findAll(): Promise<${className}[]> {
    const records = await ${className}Model.find();
    return records.map(data => new ${className}(
      data._id,
${parsedFields.map(f => `      data.${f.name},`).join('\n')}
    ));
  }
}
`;
  } else {
    classPrefix = 'InMemory';
    repoFilename = `InMemory${className}Repository.ts`;
    repositoryContent = `import { ${className} } from '../../domain/entities/${className}.js';
import { I${className}Repository } from '../../domain/repositories/I${className}Repository.js';

export class InMemory${className}Repository implements I${className}Repository {
  private readonly items = new Map<string, ${className}>();

  async findById(id: string): Promise<${className} | null> {
    return this.items.get(id) || null;
  }

  async save(entity: ${className}): Promise<void> {
    this.items.set(entity.id, entity);
  }

  async findAll(): Promise<${className}[]> {
    return Array.from(this.items.values());
  }
}
`;
  }

  await fs.ensureDir(path.join(cwd, 'src/infrastructure/database'));
  await fs.writeFile(path.join(cwd, `src/infrastructure/database/${repoFilename}`), repositoryContent);

  // 3. Application UseCase
  const usecaseContent = `import { ${className} } from '../../domain/entities/${className}.js';
import { I${className}Repository } from '../../domain/repositories/I${className}Repository.js';

export class Create${className}UseCase {
  constructor(private readonly repository: I${className}Repository) {}

  async execute(data: Omit<${className}, 'id'>): Promise<${className}> {
    const id = crypto.randomUUID();
    const entity = new ${className}(
      id,
${parsedFields.map(f => `      data.${f.name},`).join('\n')}
    );
    await this.repository.save(entity);
    return entity;
  }
}

export class Get${className}UseCase {
  constructor(private readonly repository: I${className}Repository) {}

  async execute(id: string): Promise<${className} | null> {
    return await this.repository.findById(id);
  }
}
`;
  await fs.ensureDir(path.join(cwd, `src/application/usecases/${camelName}`));
  await fs.writeFile(path.join(cwd, `src/application/usecases/${camelName}/Create${className}UseCase.ts`), usecaseContent);

  // 4. Infrastructure Controller
  let controllerContent = '';
  if (framework === 'Fastify') {
    controllerContent = `import { FastifyRequest, FastifyReply } from 'fastify';
import { Create${className}UseCase, Get${className}UseCase } from '../../../application/usecases/${camelName}/Create${className}UseCase.js';

export class ${className}Controller {
  constructor(
    private readonly createUseCase: Create${className}UseCase,
    private readonly getUseCase: Get${className}UseCase
  ) {}

  async create(request: FastifyRequest, reply: FastifyReply) {
    const data = request.body as any;
    const result = await this.createUseCase.execute(data);
    return reply.status(201).send(result);
  }

  async get(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.getUseCase.execute(request.params.id);
    if (!result) return reply.status(404).send({ message: 'Not found' });
    return reply.status(200).send(result);
  }
}
`;
  } else if (framework === 'Express') {
    controllerContent = `import { Request, Response } from 'express';
import { Create${className}UseCase, Get${className}UseCase } from '../../../application/usecases/${camelName}/Create${className}UseCase.js';

export class ${className}Controller {
  constructor(
    private readonly createUseCase: Create${className}UseCase,
    private readonly getUseCase: Get${className}UseCase
  ) {}

  async create(req: Request, res: Response) {
    try {
      const data = req.body;
      const result = await this.createUseCase.execute(data);
      res.status(201).json(result);
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  }

  async get(req: Request, res: Response) {
    try {
      const result = await this.getUseCase.execute(req.params.id);
      if (!result) {
        return res.status(404).json({ message: 'Not found' });
      }
      res.status(200).json(result);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  }
}
`;
  } else if (framework === 'Koa') {
    controllerContent = `import { Context } from 'koa';
import { Create${className}UseCase, Get${className}UseCase } from '../../../application/usecases/${camelName}/Create${className}UseCase.js';

export class ${className}Controller {
  constructor(
    private readonly createUseCase: Create${className}UseCase,
    private readonly getUseCase: Get${className}UseCase
  ) {}

  async create(ctx: Context) {
    try {
      const data = ctx.request.body as any;
      const result = await this.createUseCase.execute(data);
      ctx.status = 201;
      ctx.body = result;
    } catch (e: any) {
      ctx.status = 400;
      ctx.body = { error: e.message };
    }
  }

  async get(ctx: Context) {
    try {
      const result = await this.getUseCase.execute(ctx.params.id);
      if (!result) {
        ctx.status = 404;
        ctx.body = { message: 'Not found' };
        return;
      }
      ctx.status = 200;
      ctx.body = result;
    } catch (e: any) {
      ctx.status = 500;
      ctx.body = { error: e.message };
    }
  }
}
`;
  }

  await fs.ensureDir(path.join(cwd, `src/infrastructure/http/controllers`));
  await fs.writeFile(path.join(cwd, `src/infrastructure/http/controllers/${className}Controller.ts`), controllerContent);

  console.log(chalk.green(`\n✅ Resource ${className} successfully generated!`));
  console.log(chalk.white(`Files created:`));
  console.log(chalk.cyan(`  - src/domain/entities/${className}.ts`));
  console.log(chalk.cyan(`  - src/domain/repositories/I${className}Repository.ts`));
  console.log(chalk.cyan(`  - src/infrastructure/database/${repoFilename}`));
  console.log(chalk.cyan(`  - src/application/usecases/${camelName}/Create${className}UseCase.ts`));
  console.log(chalk.cyan(`  - src/infrastructure/http/controllers/${className}Controller.ts`));
  
  if (orm === 'Prisma') {
    console.log(chalk.yellow(`\n⚠️  Run 'npx prisma format && npx prisma db push' to apply DB changes.`));
  }

  console.log(chalk.magenta(`\n📦 DI Auto-Registration Snippet (add to src/infrastructure/di/container.ts):`));
  console.log(chalk.gray(`
  import { asClass } from 'awilix';
  import { ${classPrefix}${className}Repository } from '../database/${repoFilename.replace('.ts', '.js')}';
  import { Create${className}UseCase, Get${className}UseCase } from '../../application/usecases/${camelName}/Create${className}UseCase.js';
  import { ${className}Controller } from '../http/controllers/${className}Controller.js';

  container.register({
    ${camelName}Repository: asClass(${classPrefix}${className}Repository).singleton(),
    create${className}UseCase: asClass(Create${className}UseCase).singleton(),
    get${className}UseCase: asClass(Get${className}UseCase).singleton(),
    ${camelName}Controller: asClass(${className}Controller).singleton(),
  });
  `));

  console.log(chalk.yellow(`⚠️  Don't forget to wire the routes!`));
}
