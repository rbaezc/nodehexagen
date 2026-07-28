import { Framework, Orm, Validation } from './types.js';

export const userEntityContent = `export class User {
  constructor(
    public readonly id: string,
    public email: string,
    public passwordHash: string,
    public roles: string[],
  ) {}
}
`;

export const userRepositoryPortContent = `import { User } from '../entities/User.js';

export interface IUserRepository {
  findById(id: string, ctx?: unknown): Promise<User | null>;
  findByEmail(email: string, ctx?: unknown): Promise<User | null>;
  save(user: User, ctx?: unknown): Promise<void>;
}
`;

export const inMemoryUserRepositoryContent = `import { User } from '../../domain/entities/User.js';
import { IUserRepository } from '../../domain/repositories/IUserRepository.js';

export class InMemoryUserRepository implements IUserRepository {
  private readonly items = new Map<string, User>();

  async findById(id: string, _ctx?: unknown): Promise<User | null> {
    return this.items.get(id) || null;
  }

  async findByEmail(email: string, _ctx?: unknown): Promise<User | null> {
    for (const user of this.items.values()) {
      if (user.email === email) return user;
    }
    return null;
  }

  async save(user: User, _ctx?: unknown): Promise<void> {
    this.items.set(user.id, user);
  }
}
`;

export interface UserRepoAdapter {
  classPrefix: string;
  filename: string;
  content: string;
  /** Extra files this adapter needs alongside it (e.g. the Mongoose model). */
  extraFiles?: Record<string, string>;
}

/** The User model/table definition each ORM needs, added once at init (unlike gen:resource's
 * per-resource models, which get appended on demand). */
export function userOrmSchemaAddition(orm: Orm): string | null {
  if (orm === 'Prisma') {
    return `\nmodel User {\n  id String @id @default(uuid())\n  email String @unique\n  passwordHash String\n  roles String[]\n}\n`;
  }
  if (orm === 'Drizzle') {
    return `\nexport const users = pgTable('users', {\n  id: uuid('id').primaryKey(),\n  email: text('email').notNull().unique(),\n  passwordHash: text('password_hash').notNull(),\n  roles: text('roles').array().notNull(),\n});\n`;
  }
  return null;
}

export function buildUserRepository(orm: Orm): UserRepoAdapter | null {
  if (orm === 'Prisma') {
    return {
      classPrefix: 'Prisma',
      filename: 'PrismaUserRepository.ts',
      content: `import { Prisma } from '@prisma/client';
import { prisma } from './prismaClient.js';
import { User } from '../../domain/entities/User.js';
import { IUserRepository } from '../../domain/repositories/IUserRepository.js';

export class PrismaUserRepository implements IUserRepository {
  private client(ctx?: unknown) {
    return (ctx as Prisma.TransactionClient) ?? prisma;
  }

  async findById(id: string, ctx?: unknown): Promise<User | null> {
    const data = await this.client(ctx).user.findUnique({ where: { id } });
    if (!data) return null;
    return new User(data.id, data.email, data.passwordHash, data.roles);
  }

  async findByEmail(email: string, ctx?: unknown): Promise<User | null> {
    const data = await this.client(ctx).user.findUnique({ where: { email } });
    if (!data) return null;
    return new User(data.id, data.email, data.passwordHash, data.roles);
  }

  async save(user: User, ctx?: unknown): Promise<void> {
    await this.client(ctx).user.upsert({
      where: { id: user.id },
      update: { email: user.email, passwordHash: user.passwordHash, roles: user.roles },
      create: { id: user.id, email: user.email, passwordHash: user.passwordHash, roles: user.roles },
    });
  }
}
`,
    };
  }

  if (orm === 'Drizzle') {
    return {
      classPrefix: 'Drizzle',
      filename: 'DrizzleUserRepository.ts',
      content: `import { eq } from 'drizzle-orm';
import { db } from './drizzleClient.js';
import { User } from '../../domain/entities/User.js';
import { IUserRepository } from '../../domain/repositories/IUserRepository.js';
import { users } from './schema.js';

export class DrizzleUserRepository implements IUserRepository {
  private client(ctx?: unknown) {
    return (ctx as typeof db) ?? db;
  }

  async findById(id: string, ctx?: unknown): Promise<User | null> {
    const [data] = await this.client(ctx).select().from(users).where(eq(users.id, id));
    if (!data) return null;
    return new User(data.id, data.email, data.passwordHash, data.roles);
  }

  async findByEmail(email: string, ctx?: unknown): Promise<User | null> {
    const [data] = await this.client(ctx).select().from(users).where(eq(users.email, email));
    if (!data) return null;
    return new User(data.id, data.email, data.passwordHash, data.roles);
  }

  async save(user: User, ctx?: unknown): Promise<void> {
    await this.client(ctx).insert(users).values({
      id: user.id,
      email: user.email,
      passwordHash: user.passwordHash,
      roles: user.roles,
    }).onConflictDoUpdate({
      target: users.id,
      set: { email: user.email, passwordHash: user.passwordHash, roles: user.roles },
    });
  }
}
`,
    };
  }

  if (orm === 'Mongoose') {
    const userModelContent = `import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  _id: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true },
  roles: { type: [String], required: true },
}, { _id: false });

export const UserModel = mongoose.model('User', schema);
`;
    return {
      classPrefix: 'Mongoose',
      filename: 'MongooseUserRepository.ts',
      content: `import mongoose from 'mongoose';
import { User } from '../../domain/entities/User.js';
import { IUserRepository } from '../../domain/repositories/IUserRepository.js';
import { UserModel } from './UserModel.js';

export class MongooseUserRepository implements IUserRepository {
  async findById(id: string, ctx?: unknown): Promise<User | null> {
    const data = await UserModel.findById(id, undefined, { session: ctx as mongoose.ClientSession | undefined });
    if (!data) return null;
    return new User(data._id, data.email, data.passwordHash, data.roles);
  }

  async findByEmail(email: string, ctx?: unknown): Promise<User | null> {
    const data = await UserModel.findOne({ email }, undefined, { session: ctx as mongoose.ClientSession | undefined });
    if (!data) return null;
    return new User(data._id, data.email, data.passwordHash, data.roles);
  }

  async save(user: User, ctx?: unknown): Promise<void> {
    await UserModel.findByIdAndUpdate(
      user.id,
      { _id: user.id, email: user.email, passwordHash: user.passwordHash, roles: user.roles },
      { upsert: true, new: true, session: ctx as mongoose.ClientSession | undefined },
    );
  }
}
`,
      extraFiles: { 'UserModel.ts': userModelContent },
    };
  }

  return null;
}

export function buildAuthDto(validation: Validation): string {
  if (validation === 'Zod') {
    return `import { z } from 'zod';

export const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
});
export type RegisterDto = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
export type LoginDto = z.infer<typeof loginSchema>;
`;
  }

  if (validation === 'ClassValidator') {
    return `import { IsEmail, IsString, MinLength } from 'class-validator';

export class RegisterDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8)
  password!: string;
}

export class LoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  password!: string;
}
`;
  }

  return `export interface RegisterDto {
  email: string;
  password: string;
}

export interface LoginDto {
  email: string;
  password: string;
}
`;
}

// Written to src/application/usecases/auth/, three levels below src/ - needs '../../../'.
export const authUseCasesContent = `import bcrypt from 'bcryptjs';
import { User } from '../../../domain/entities/User.js';
import { IUserRepository } from '../../../domain/repositories/IUserRepository.js';
import { IAuthPort } from '../../../domain/ports/IAuthPort.js';
import { DomainException } from '../../../domain/exceptions/DomainException.js';
import { UnauthorizedException } from '../../../domain/exceptions/UnauthorizedException.js';

const SALT_ROUNDS = 10;

export class RegisterUseCase {
  constructor(private readonly userRepository: IUserRepository) {}

  async execute(data: { email: string; password: string }): Promise<User> {
    const existing = await this.userRepository.findByEmail(data.email);
    if (existing) throw new DomainException('Email already registered', 409);

    const passwordHash = await bcrypt.hash(data.password, SALT_ROUNDS);
    const user = new User(crypto.randomUUID(), data.email, passwordHash, ['user']);
    await this.userRepository.save(user);
    return user;
  }
}

export class LoginUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly authService: IAuthPort,
  ) {}

  async execute(data: { email: string; password: string }): Promise<{ token: string }> {
    const user = await this.userRepository.findByEmail(data.email);
    if (!user) throw new UnauthorizedException('Invalid credentials');

    const valid = await bcrypt.compare(data.password, user.passwordHash);
    if (!valid) throw new UnauthorizedException('Invalid credentials');

    const token = this.authService.sign({ sub: user.id, roles: user.roles });
    return { token };
  }
}
`;

function bodyExprFor(framework: Framework): string {
  return { Fastify: 'request.body', Express: 'req.body', Koa: 'ctx.request.body' }[framework];
}

function badRequestSnippet(framework: Framework, body: string): string {
  if (framework === 'Fastify') return `return reply.status(400).send(${body});`;
  if (framework === 'Express') return `return res.status(400).json(${body});`;
  return `ctx.status = 400;\n      ctx.body = ${body};\n      return;`;
}

/** Parses+validates the request body per the project's validation choice, binding the result to
 * a local `varName`. Mirrors buildCreateMethodBody's per-validation branching in validation.ts. */
function parseAuthBody(framework: Framework, validation: Validation, schemaName: string, dtoName: string, varName: string): string {
  const bodyExpr = bodyExprFor(framework);

  if (validation === 'Zod') {
    return `const parsed = ${schemaName}.safeParse(${bodyExpr});
    if (!parsed.success) {
      ${badRequestSnippet(framework, '{ error: parsed.error.flatten() }')}
    }
    const ${varName} = parsed.data;`;
  }

  if (validation === 'ClassValidator') {
    return `const ${varName}Dto = plainToInstance(${dtoName}, ${bodyExpr});
    const errors = await validate(${varName}Dto);
    if (errors.length > 0) {
      ${badRequestSnippet(framework, '{ errors }')}
    }
    const ${varName} = ${varName}Dto;`;
  }

  return `const ${varName} = ${bodyExpr} as ${dtoName};`;
}

function authDtoImports(validation: Validation): string[] {
  const dtoPath = '../../../application/dtos/AuthDto.js';
  if (validation === 'Zod') return [`import { registerSchema, loginSchema } from '${dtoPath}';`];
  if (validation === 'ClassValidator') {
    return [
      `import { RegisterDto, LoginDto } from '${dtoPath}';`,
      `import { plainToInstance } from 'class-transformer';`,
      `import { validate } from 'class-validator';`,
    ];
  }
  return [`import { RegisterDto, LoginDto } from '${dtoPath}';`];
}

export function buildAuthController(framework: Framework, validation: Validation): string {
  const registerBody = parseAuthBody(framework, validation, 'registerSchema', 'RegisterDto', 'data');
  const loginBody = parseAuthBody(framework, validation, 'loginSchema', 'LoginDto', 'data');
  const dtoImports = authDtoImports(validation).join('\n');

  if (framework === 'Fastify') {
    return `import { FastifyRequest, FastifyReply } from 'fastify';
import { RegisterUseCase, LoginUseCase } from '../../../application/usecases/auth/AuthUseCases.js';
${dtoImports}

export class AuthController {
  constructor(
    private readonly registerUseCase: RegisterUseCase,
    private readonly loginUseCase: LoginUseCase
  ) {}

  async register(request: FastifyRequest, reply: FastifyReply) {
    ${registerBody}
    const user = await this.registerUseCase.execute(data);
    return reply.status(201).send({ id: user.id, email: user.email, roles: user.roles });
  }

  async login(request: FastifyRequest, reply: FastifyReply) {
    ${loginBody}
    const result = await this.loginUseCase.execute(data);
    return reply.status(200).send(result);
  }
}
`;
  }

  if (framework === 'Express') {
    return `import { Request, Response } from 'express';
import { RegisterUseCase, LoginUseCase } from '../../../application/usecases/auth/AuthUseCases.js';
${dtoImports}

export class AuthController {
  constructor(
    private readonly registerUseCase: RegisterUseCase,
    private readonly loginUseCase: LoginUseCase
  ) {}

  async register(req: Request, res: Response) {
    ${registerBody}
    const user = await this.registerUseCase.execute(data);
    res.status(201).json({ id: user.id, email: user.email, roles: user.roles });
  }

  async login(req: Request, res: Response) {
    ${loginBody}
    const result = await this.loginUseCase.execute(data);
    res.status(200).json(result);
  }
}
`;
  }

  // Koa
  return `import { Context } from 'koa';
import { RegisterUseCase, LoginUseCase } from '../../../application/usecases/auth/AuthUseCases.js';
${dtoImports}

export class AuthController {
  constructor(
    private readonly registerUseCase: RegisterUseCase,
    private readonly loginUseCase: LoginUseCase
  ) {}

  async register(ctx: Context) {
    ${registerBody}
    const user = await this.registerUseCase.execute(data);
    ctx.status = 201;
    ctx.body = { id: user.id, email: user.email, roles: user.roles };
  }

  async login(ctx: Context) {
    ${loginBody}
    const result = await this.loginUseCase.execute(data);
    ctx.status = 200;
    ctx.body = result;
  }
}
`;
}
