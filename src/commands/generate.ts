import fs from 'fs-extra';
import path from 'path';
import chalk from 'chalk';

import { Framework, Orm, ParsedField, Validation } from '../generators/types.js';
import { mapFieldType, buildDto, sampleValueFor, buildCreateMethodBody } from '../generators/validation.js';
import { ROUTE_MARKER } from '../generators/routes.js';
import { IMPORT_MARKER, CRADLE_MARKER, REGISTER_MARKER } from '../generators/container.js';
import { injectAtMarker, InjectAtMarkerResult } from '../utils/markerInjector.js';
import { readProjectChoices } from '../utils/projectChoices.js';
import { buildResourceIntegrationTest } from '../generators/integrationTests.js';

function buildInMemoryRepository(className: string): string {
  return `import { ${className} } from '../../domain/entities/${className}.js';
import { I${className}Repository } from '../../domain/repositories/I${className}Repository.js';
import { PaginationParams, PaginatedResult } from '../../domain/shared/Pagination.js';

export class InMemory${className}Repository implements I${className}Repository {
  private readonly items = new Map<string, ${className}>();

  // _ctx is accepted for interface compatibility with the ORM-backed repositories, which use it
  // to run inside a unit-of-work transaction. There is no real transaction to join in memory.
  async findById(id: string, _ctx?: unknown): Promise<${className} | null> {
    return this.items.get(id) || null;
  }

  async save(entity: ${className}, _ctx?: unknown): Promise<void> {
    this.items.set(entity.id, entity);
  }

  async findAll(params?: PaginationParams, _ctx?: unknown): Promise<PaginatedResult<${className}>> {
    const all = Array.from(this.items.values());
    const page = params?.page ?? 1;
    const pageSize = params?.pageSize ?? 20;
    const start = (page - 1) * pageSize;
    return {
      items: all.slice(start, start + pageSize),
      total: all.length,
      page,
      pageSize,
    };
  }
}
`;
}

function buildOrmRepository(
  orm: Orm,
  className: string,
  camelName: string,
  fields: ParsedField[],
): { classPrefix: string; filename: string; content: string } | null {
  if (orm === 'Prisma') {
    const classPrefix = 'Prisma';
    const content = `import { Prisma } from '@prisma/client';
import { prisma } from './prismaClient.js';
import { ${className} } from '../../domain/entities/${className}.js';
import { I${className}Repository } from '../../domain/repositories/I${className}Repository.js';
import { PaginationParams, PaginatedResult } from '../../domain/shared/Pagination.js';

export class Prisma${className}Repository implements I${className}Repository {
  // Falls back to the shared client when not called from inside unitOfWork.execute(); a caller
  // that IS inside a transaction passes its \`tx\` through here so writes join that transaction.
  private client(ctx?: unknown) {
    return (ctx as Prisma.TransactionClient) ?? prisma;
  }

  async findById(id: string, ctx?: unknown): Promise<${className} | null> {
    const data = await this.client(ctx).${camelName}.findUnique({ where: { id } });
    if (!data) return null;
    return new ${className}(
      data.id,
${fields.map((f) => `      data.${f.name},`).join('\n')}
    );
  }

  async save(entity: ${className}, ctx?: unknown): Promise<void> {
    await this.client(ctx).${camelName}.upsert({
      where: { id: entity.id },
      update: {
${fields.map((f) => `        ${f.name}: entity.${f.name},`).join('\n')}
      },
      create: {
        id: entity.id,
${fields.map((f) => `        ${f.name}: entity.${f.name},`).join('\n')}
      }
    });
  }

  async findAll(params?: PaginationParams, ctx?: unknown): Promise<PaginatedResult<${className}>> {
    const page = params?.page ?? 1;
    const pageSize = params?.pageSize ?? 20;
    const client = this.client(ctx);
    const [records, total] = await Promise.all([
      client.${camelName}.findMany({ skip: (page - 1) * pageSize, take: pageSize }),
      client.${camelName}.count(),
    ]);
    return {
      items: records.map((data) => new ${className}(
        data.id,
${fields.map((f) => `        data.${f.name},`).join('\n')}
      )),
      total,
      page,
      pageSize,
    };
  }
}
`;
    return { classPrefix, filename: `Prisma${className}Repository.ts`, content };
  }

  if (orm === 'Drizzle') {
    const classPrefix = 'Drizzle';
    const content = `import { eq, sql } from 'drizzle-orm';
import { db } from './drizzleClient.js';
import { ${className} } from '../../domain/entities/${className}.js';
import { I${className}Repository } from '../../domain/repositories/I${className}Repository.js';
import { PaginationParams, PaginatedResult } from '../../domain/shared/Pagination.js';
import { ${camelName}s } from './schema.js';

export class Drizzle${className}Repository implements I${className}Repository {
  // Falls back to the shared db client when not called from inside unitOfWork.execute(); a caller
  // that IS inside a transaction passes its \`tx\` through here so writes join that transaction.
  private client(ctx?: unknown) {
    return (ctx as typeof db) ?? db;
  }

  async findById(id: string, ctx?: unknown): Promise<${className} | null> {
    const [data] = await this.client(ctx).select().from(${camelName}s).where(eq(${camelName}s.id, id));
    if (!data) return null;
    return new ${className}(
      data.id,
${fields.map((f) => `      data.${f.name},`).join('\n')}
    );
  }

  async save(entity: ${className}, ctx?: unknown): Promise<void> {
    await this.client(ctx).insert(${camelName}s).values({
      id: entity.id,
${fields.map((f) => `      ${f.name}: entity.${f.name},`).join('\n')}
    }).onConflictDoUpdate({
      target: ${camelName}s.id,
      set: {
${fields.map((f) => `        ${f.name}: entity.${f.name},`).join('\n')}
      }
    });
  }

  async findAll(params?: PaginationParams, ctx?: unknown): Promise<PaginatedResult<${className}>> {
    const page = params?.page ?? 1;
    const pageSize = params?.pageSize ?? 20;
    const client = this.client(ctx);
    const [records, countRows] = await Promise.all([
      client.select().from(${camelName}s).limit(pageSize).offset((page - 1) * pageSize),
      client.select({ count: sql<number>\`count(*)\` }).from(${camelName}s),
    ]);
    return {
      items: records.map((data) => new ${className}(
        data.id,
${fields.map((f) => `        data.${f.name},`).join('\n')}
      )),
      total: Number(countRows[0]?.count ?? 0),
      page,
      pageSize,
    };
  }
}
`;
    return { classPrefix, filename: `Drizzle${className}Repository.ts`, content };
  }

  if (orm === 'Mongoose') {
    const classPrefix = 'Mongoose';
    const content = `import mongoose from 'mongoose';
import { ${className} } from '../../domain/entities/${className}.js';
import { I${className}Repository } from '../../domain/repositories/I${className}Repository.js';
import { PaginationParams, PaginatedResult } from '../../domain/shared/Pagination.js';
import { ${className}Model } from './${className}Model.js';

export class Mongoose${className}Repository implements I${className}Repository {
  async findById(id: string, ctx?: unknown): Promise<${className} | null> {
    const data = await ${className}Model.findById(id, undefined, { session: ctx as mongoose.ClientSession | undefined });
    if (!data) return null;
    return new ${className}(
      data._id,
${fields.map((f) => `      data.${f.name},`).join('\n')}
    );
  }

  async save(entity: ${className}, ctx?: unknown): Promise<void> {
    await ${className}Model.findByIdAndUpdate(
      entity.id,
      {
        _id: entity.id,
${fields.map((f) => `        ${f.name}: entity.${f.name},`).join('\n')}
      },
      { upsert: true, new: true, session: ctx as mongoose.ClientSession | undefined }
    );
  }

  async findAll(params?: PaginationParams, ctx?: unknown): Promise<PaginatedResult<${className}>> {
    const page = params?.page ?? 1;
    const pageSize = params?.pageSize ?? 20;
    const session = ctx as mongoose.ClientSession | undefined;
    const [records, total] = await Promise.all([
      ${className}Model.find({}, undefined, { session }).skip((page - 1) * pageSize).limit(pageSize),
      ${className}Model.countDocuments({}).session(session ?? null),
    ]);
    return {
      items: records.map((data) => new ${className}(
        data._id,
${fields.map((f) => `        data.${f.name},`).join('\n')}
      )),
      total,
      page,
      pageSize,
    };
  }
}
`;
    return { classPrefix, filename: `Mongoose${className}Repository.ts`, content };
  }

  return null;
}

function buildMongooseModel(className: string, fields: ParsedField[]): string {
  return `import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  _id: { type: String, required: true },
${fields.map((f) => `  ${f.name}: { type: ${mapFieldType(f.type, 'mongoose')}, required: true },`).join('\n')}
}, { _id: false });

export const ${className}Model = mongoose.model('${className}', schema);
`;
}

function controllerValidationImports(className: string, validation: Validation): string[] {
  const dtoPath = `../../../application/dtos/Create${className}Dto.js`;
  if (validation === 'Zod') return [`import { create${className}Schema } from '${dtoPath}';`];
  if (validation === 'ClassValidator') {
    return [
      `import { Create${className}Dto } from '${dtoPath}';`,
      `import { plainToInstance } from 'class-transformer';`,
      `import { validate } from 'class-validator';`,
    ];
  }
  return [`import { Create${className}Dto } from '${dtoPath}';`];
}

function buildController(
  framework: Framework,
  validation: Validation,
  className: string,
  camelName: string,
): string {
  const validationImports = controllerValidationImports(className, validation).join('\n');
  const createBody = buildCreateMethodBody(framework, validation, className);

  if (framework === 'Fastify') {
    return `import { FastifyRequest, FastifyReply } from 'fastify';
import { Create${className}UseCase, Get${className}UseCase, List${className}UseCase } from '../../../application/usecases/${camelName}/Create${className}UseCase.js';
import { parsePagination } from '../pagination.js';
${validationImports}

export class ${className}Controller {
  constructor(
    private readonly create${className}UseCase: Create${className}UseCase,
    private readonly get${className}UseCase: Get${className}UseCase,
    private readonly list${className}UseCase: List${className}UseCase
  ) {}

  async create(request: FastifyRequest, reply: FastifyReply) {
${createBody}
  }

  async get(request: FastifyRequest, reply: FastifyReply) {
    const { id } = request.params as { id: string };
    const result = await this.get${className}UseCase.execute(id);
    if (!result) return reply.status(404).send({ message: 'Not found' });
    return reply.status(200).send(result);
  }

  async list(request: FastifyRequest, reply: FastifyReply) {
    const { page, pageSize } = parsePagination(request.query as Record<string, unknown>);
    const result = await this.list${className}UseCase.execute({ page, pageSize });
    return reply.status(200).send(result);
  }
}
`;
  }

  if (framework === 'Express') {
    return `import { Request, Response } from 'express';
import { Create${className}UseCase, Get${className}UseCase, List${className}UseCase } from '../../../application/usecases/${camelName}/Create${className}UseCase.js';
import { parsePagination } from '../pagination.js';
${validationImports}

export class ${className}Controller {
  constructor(
    private readonly create${className}UseCase: Create${className}UseCase,
    private readonly get${className}UseCase: Get${className}UseCase,
    private readonly list${className}UseCase: List${className}UseCase
  ) {}

  async create(req: Request, res: Response) {
${createBody}
  }

  async get(req: Request, res: Response) {
    const result = await this.get${className}UseCase.execute(req.params.id);
    if (!result) {
      return res.status(404).json({ message: 'Not found' });
    }
    res.status(200).json(result);
  }

  async list(req: Request, res: Response) {
    const { page, pageSize } = parsePagination(req.query as Record<string, unknown>);
    const result = await this.list${className}UseCase.execute({ page, pageSize });
    res.status(200).json(result);
  }
}
`;
  }

  // Koa
  return `import { Context } from 'koa';
import { Create${className}UseCase, Get${className}UseCase, List${className}UseCase } from '../../../application/usecases/${camelName}/Create${className}UseCase.js';
import { parsePagination } from '../pagination.js';
${validationImports}

export class ${className}Controller {
  constructor(
    private readonly create${className}UseCase: Create${className}UseCase,
    private readonly get${className}UseCase: Get${className}UseCase,
    private readonly list${className}UseCase: List${className}UseCase
  ) {}

  async create(ctx: Context) {
${createBody}
  }

  async get(ctx: Context) {
    const result = await this.get${className}UseCase.execute(ctx.params.id);
    if (!result) {
      ctx.status = 404;
      ctx.body = { message: 'Not found' };
      return;
    }
    ctx.status = 200;
    ctx.body = result;
  }

  async list(ctx: Context) {
    const { page, pageSize } = parsePagination(ctx.query as Record<string, unknown>);
    const result = await this.list${className}UseCase.execute({ page, pageSize });
    ctx.status = 200;
    ctx.body = result;
  }
}
`;
}

function buildRouteBlock(
  framework: Framework,
  camelName: string,
  protect: boolean,
  roles: string[],
  idempotent: boolean,
): string {
  const controllerRef = `container.cradle.${camelName}Controller`;
  const rolesArgs = roles.map((r) => `'${r}'`).join(', ');
  const guard = `authorize(${rolesArgs})`;

  if (framework === 'Fastify') {
    const listGetOpts = protect ? `, { preHandler: [authenticate, ${guard}] }` : '';
    const postPreHandlers = [...(protect ? ['authenticate', guard] : []), ...(idempotent ? ['idempotencyPreHandler'] : [])];
    const postOptsParts = [
      ...(postPreHandlers.length ? [`preHandler: [${postPreHandlers.join(', ')}]`] : []),
      ...(idempotent ? ['onSend: idempotencyOnSend'] : []),
    ];
    const postOpts = postOptsParts.length ? `, { ${postOptsParts.join(', ')} }` : '';
    return `server.get('/${camelName}s'${listGetOpts}, (request: FastifyRequest, reply: FastifyReply) => ${controllerRef}.list(request, reply));
server.get('/${camelName}s/:id'${listGetOpts}, (request: FastifyRequest, reply: FastifyReply) => ${controllerRef}.get(request, reply));
server.post('/${camelName}s'${postOpts}, (request: FastifyRequest, reply: FastifyReply) => ${controllerRef}.create(request, reply));`;
  }

  if (framework === 'Express') {
    const listGetArgs = protect ? `authenticate, ${guard}, ` : '';
    const postMiddlewares = [...(protect ? ['authenticate', guard] : []), ...(idempotent ? ['idempotency'] : [])];
    const postArgs = postMiddlewares.length ? `${postMiddlewares.join(', ')}, ` : '';
    return `app.get('/${camelName}s', ${listGetArgs}asyncHandler((req, res) => ${controllerRef}.list(req, res)));
app.get('/${camelName}s/:id', ${listGetArgs}asyncHandler((req, res) => ${controllerRef}.get(req, res)));
app.post('/${camelName}s', ${postArgs}asyncHandler((req, res) => ${controllerRef}.create(req, res)));`;
  }

  // Koa
  const listGetArgs = protect ? `authenticate, ${guard}, ` : '';
  const postMiddlewares = [...(protect ? ['authenticate', guard] : []), ...(idempotent ? ['idempotency'] : [])];
  const postArgs = postMiddlewares.length ? `${postMiddlewares.join(', ')}, ` : '';
  return `router.get('/${camelName}s', ${listGetArgs}(ctx) => ${controllerRef}.list(ctx));
router.get('/${camelName}s/:id', ${listGetArgs}(ctx) => ${controllerRef}.get(ctx));
router.post('/${camelName}s', ${postArgs}(ctx) => ${controllerRef}.create(ctx));`;
}

function buildUseCases(className: string, camelName: string, fields: ParsedField[]): string {
  // Written to src/application/usecases/<camelName>/, three levels below src/ - needs '../../../'.
  // Constructor param is named to match the container's cradle key (`${camelName}Repository`)
  // exactly, not a generic `repository` - awilix's InjectionMode.CLASSIC resolves dependencies by
  // parsing constructor parameter names, so a mismatched name fails at request time with
  // AwilixResolutionError rather than at compile time.
  const repoParam = `${camelName}Repository`;
  return `import { ${className} } from '../../../domain/entities/${className}.js';
import { I${className}Repository } from '../../../domain/repositories/I${className}Repository.js';
import { PaginationParams, PaginatedResult } from '../../../domain/shared/Pagination.js';

export class Create${className}UseCase {
  constructor(private readonly ${repoParam}: I${className}Repository) {}

  async execute(data: Omit<${className}, 'id'>): Promise<${className}> {
    const id = crypto.randomUUID();
    const entity = new ${className}(
      id,
${fields.map((f) => `      data.${f.name},`).join('\n')}
    );
    await this.${repoParam}.save(entity);
    return entity;
  }
}

export class Get${className}UseCase {
  constructor(private readonly ${repoParam}: I${className}Repository) {}

  async execute(id: string): Promise<${className} | null> {
    return await this.${repoParam}.findById(id);
  }
}

export class List${className}UseCase {
  constructor(private readonly ${repoParam}: I${className}Repository) {}

  async execute(params?: PaginationParams): Promise<PaginatedResult<${className}>> {
    return await this.${repoParam}.findAll(params);
  }
}
`;
}

function buildGeneratedTest(className: string, camelName: string, fields: ParsedField[]): string {
  return `import { Create${className}UseCase } from '../../../src/application/usecases/${camelName}/Create${className}UseCase.js';
import { InMemory${className}Repository } from '../../../src/infrastructure/database/InMemory${className}Repository.js';

describe('Create${className}UseCase', () => {
  it('creates and persists a new ${className}', async () => {
    const repository = new InMemory${className}Repository();
    const useCase = new Create${className}UseCase(repository);

    const result = await useCase.execute({
${fields.map((f) => `      ${f.name}: ${sampleValueFor(f.type)},`).join('\n')}
    } as any);

    expect(result.id).toBeDefined();
    const found = await repository.findById(result.id);
    expect(found).toEqual(result);
  });
});
`;
}

export interface GenerateOptions {
  protect?: boolean;
  roles?: string[];
  idempotent?: boolean;
}

export async function generateCommand(resourceName: string, fields: string[], options: GenerateOptions = {}) {
  const cwd = process.cwd();
  const protect = options.protect ?? false;
  const roles = options.roles ?? [];
  const idempotent = options.idempotent ?? false;

  const { framework, orm, validation, auth } = await readProjectChoices(cwd);

  if (protect && auth !== 'JWT') {
    throw new Error(
      `--protect requires a project initialized with --auth JWT (this project has auth: ${auth}). Re-run 'init' with JWT auth, or drop --protect.`,
    );
  }

  console.log(
    chalk.blue(
      `\nGenerating vertical slice for Resource: ${chalk.bold(resourceName)} (Framework: ${framework}, ORM: ${orm}, Validation: ${validation}${protect ? `, Protected: roles=${roles.join(',') || '<any authenticated>'}` : ''})`,
    ),
  );

  const className = resourceName.charAt(0).toUpperCase() + resourceName.slice(1);
  const camelName = resourceName.charAt(0).toLowerCase() + resourceName.slice(1);

  const parsedFields: ParsedField[] = fields.map((f) => {
    const [name, type] = f.split(':');
    return { name, type: type || 'string' };
  });

  // 1. Domain Entity
  const entityContent = `export class ${className} {
  constructor(
    public readonly id: string,
${parsedFields.map((f) => `    public ${f.name}: ${f.type},`).join('\n')}
  ) {}

  // Domain logic methods can be added here
}
`;
  await fs.ensureDir(path.join(cwd, 'src/domain/entities'));
  await fs.writeFile(path.join(cwd, `src/domain/entities/${className}.ts`), entityContent);

  // 2. Repository Interface (Port)
  // `ctx` is an opaque unit-of-work transaction handle (see IUnitOfWork.execute) - repositories
  // ignore it when absent, and use it to join an in-flight transaction when a caller passes one.
  const repoPortContent = `import { ${className} } from '../entities/${className}.js';
import { PaginationParams, PaginatedResult } from '../shared/Pagination.js';

export interface I${className}Repository {
  findById(id: string, ctx?: unknown): Promise<${className} | null>;
  save(entity: ${className}, ctx?: unknown): Promise<void>;
  findAll(params?: PaginationParams, ctx?: unknown): Promise<PaginatedResult<${className}>>;
}
`;
  await fs.ensureDir(path.join(cwd, 'src/domain/repositories'));
  await fs.writeFile(path.join(cwd, `src/domain/repositories/I${className}Repository.ts`), repoPortContent);

  // 2.5 Repositories: InMemory is always generated (fast, DB-less test double); the ORM-specific
  // one is generated additionally when an ORM was chosen, and is what actually gets wired into DI.
  await fs.ensureDir(path.join(cwd, 'src/infrastructure/database'));
  await fs.writeFile(
    path.join(cwd, `src/infrastructure/database/InMemory${className}Repository.ts`),
    buildInMemoryRepository(className),
  );

  let registryClassPrefix = 'InMemory';
  let registryFilename = `InMemory${className}Repository.ts`;

  if (orm !== 'None') {
    const ormRepo = buildOrmRepository(orm, className, camelName, parsedFields);
    if (ormRepo) {
      registryClassPrefix = ormRepo.classPrefix;
      registryFilename = ormRepo.filename;
      await fs.writeFile(path.join(cwd, `src/infrastructure/database/${ormRepo.filename}`), ormRepo.content);
    }

    if (orm === 'Prisma') {
      const prismaSchemaPath = path.join(cwd, 'prisma/schema.prisma');
      if (fs.existsSync(prismaSchemaPath)) {
        const modelString = `\nmodel ${className} {\n  id String @id @default(uuid())\n${parsedFields.map((f) => `  ${f.name} ${mapFieldType(f.type, 'prisma')}`).join('\n')}\n}\n`;
        await fs.appendFile(prismaSchemaPath, modelString);
      }
    } else if (orm === 'Drizzle') {
      const drizzleSchemaPath = path.join(cwd, 'src/infrastructure/database/schema.ts');
      if (fs.existsSync(drizzleSchemaPath)) {
        const tableString = `\nexport const ${camelName}s = pgTable('${camelName}s', {\n  id: uuid('id').primaryKey(),\n${parsedFields.map((f) => `  ${f.name}: ${mapFieldType(f.type, 'drizzleColumn')}('${f.name}').notNull(),`).join('\n')}\n});\n`;
        await fs.appendFile(drizzleSchemaPath, tableString);
      }
    } else if (orm === 'Mongoose') {
      await fs.writeFile(
        path.join(cwd, `src/infrastructure/database/${className}Model.ts`),
        buildMongooseModel(className, parsedFields),
      );
    }
  }

  // 3. DTO
  await fs.ensureDir(path.join(cwd, 'src/application/dtos'));
  await fs.writeFile(path.join(cwd, `src/application/dtos/Create${className}Dto.ts`), buildDto(className, parsedFields, validation));

  // 4. Application UseCases
  await fs.ensureDir(path.join(cwd, `src/application/usecases/${camelName}`));
  await fs.writeFile(
    path.join(cwd, `src/application/usecases/${camelName}/Create${className}UseCase.ts`),
    buildUseCases(className, camelName, parsedFields),
  );

  // 5. Infrastructure Controller
  await fs.ensureDir(path.join(cwd, `src/infrastructure/http/controllers`));
  await fs.writeFile(
    path.join(cwd, `src/infrastructure/http/controllers/${className}Controller.ts`),
    buildController(framework, validation, className, camelName),
  );

  // 6. Generated test
  await fs.ensureDir(path.join(cwd, `tests/unit/${camelName}`));
  await fs.writeFile(
    path.join(cwd, `tests/unit/${camelName}/Create${className}UseCase.test.ts`),
    buildGeneratedTest(className, camelName, parsedFields),
  );

  // 6.5 Integration test against the real ORM repository (testcontainers-backed - see
  // jest.integration.config.ts), proving unitOfWork.execute() rolls back on failure for real
  if (orm !== 'None') {
    await fs.ensureDir(path.join(cwd, `tests/integration/${camelName}`));
    await fs.writeFile(
      path.join(cwd, `tests/integration/${camelName}/${className}Repository.integration.test.ts`),
      buildResourceIntegrationTest(orm, className, camelName, parsedFields),
    );
  }

  // 7. Auto-wire DI (container.ts) and routes (routes/index.ts)
  const containerPath = path.join(cwd, 'src/infrastructure/di/container.ts');
  const routesPath = path.join(cwd, 'src/infrastructure/http/routes/index.ts');

  const importBlock = `import { ${registryClassPrefix}${className}Repository } from '../database/${registryFilename.replace('.ts', '.js')}';
import { I${className}Repository } from '../../domain/repositories/I${className}Repository.js';
import { Create${className}UseCase, Get${className}UseCase, List${className}UseCase } from '../../application/usecases/${camelName}/Create${className}UseCase.js';
import { ${className}Controller } from '../http/controllers/${className}Controller.js';`;

  const cradleBlock = `${camelName}Repository: I${className}Repository;
create${className}UseCase: Create${className}UseCase;
get${className}UseCase: Get${className}UseCase;
list${className}UseCase: List${className}UseCase;
${camelName}Controller: ${className}Controller;`;

  const registerBlock = `container.register({
  ${camelName}Repository: asClass(${registryClassPrefix}${className}Repository).singleton(),
  create${className}UseCase: asClass(Create${className}UseCase).singleton(),
  get${className}UseCase: asClass(Get${className}UseCase).singleton(),
  list${className}UseCase: asClass(List${className}UseCase).singleton(),
  ${camelName}Controller: asClass(${className}Controller).singleton(),
});`;

  const routeBlock = buildRouteBlock(framework, camelName, protect, roles, idempotent);

  const results: Record<string, InjectAtMarkerResult> = {};
  results.import = await injectAtMarker({ filePath: containerPath, marker: IMPORT_MARKER, resourceId: className, content: importBlock });
  results.cradle = await injectAtMarker({ filePath: containerPath, marker: CRADLE_MARKER, resourceId: className, content: cradleBlock });
  results.register = await injectAtMarker({ filePath: containerPath, marker: REGISTER_MARKER, resourceId: className, content: registerBlock });
  results.route = await injectAtMarker({ filePath: routesPath, marker: ROUTE_MARKER, resourceId: className, content: routeBlock });

  console.log(chalk.green(`\n✅ Resource ${className} successfully generated!`));
  console.log(chalk.white(`Files created:`));
  console.log(chalk.cyan(`  - src/domain/entities/${className}.ts`));
  console.log(chalk.cyan(`  - src/domain/repositories/I${className}Repository.ts`));
  console.log(chalk.cyan(`  - src/infrastructure/database/InMemory${className}Repository.ts`));
  if (orm !== 'None') console.log(chalk.cyan(`  - src/infrastructure/database/${registryFilename}`));
  console.log(chalk.cyan(`  - src/application/dtos/Create${className}Dto.ts`));
  console.log(chalk.cyan(`  - src/application/usecases/${camelName}/Create${className}UseCase.ts`));
  console.log(chalk.cyan(`  - src/infrastructure/http/controllers/${className}Controller.ts`));
  console.log(chalk.cyan(`  - tests/unit/${camelName}/Create${className}UseCase.test.ts`));

  const failed = Object.entries(results).filter(([, r]) => !r.injected);
  if (failed.length === 0) {
    console.log(chalk.green(`\n🔌 DI registration and routes were wired automatically.`));
  } else {
    console.log(chalk.yellow(`\n⚠️  Some auto-wiring steps could not find their injection marker and were skipped:`));
    for (const [step, result] of failed) {
      console.log(chalk.yellow(`  - ${step}: ${result.reason}`));
    }
    console.log(chalk.gray(`\nAdd the following manually where appropriate:`));
    console.log(chalk.gray(`\n--- src/infrastructure/di/container.ts ---\n${importBlock}\n\n${cradleBlock}\n\n${registerBlock}`));
    console.log(chalk.gray(`\n--- src/infrastructure/http/routes/index.ts ---\n${routeBlock}`));
  }

  if (orm === 'Prisma') {
    console.log(chalk.yellow(`\n⚠️  Run 'npx prisma format && npx prisma db push' to apply DB changes.`));
  }
}
