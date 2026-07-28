import { Orm } from './types.js';

export const unitOfWorkPortContent = `export interface IUnitOfWork {
  execute<T>(work: (ctx: unknown) => Promise<T>): Promise<T>;
}
`;

export interface UnitOfWorkAdapter {
  className: string;
  filename: string;
  content: string;
  /** Extra files this adapter needs alongside it, e.g. a shared DB client (filename -> content). */
  extraFiles?: Record<string, string>;
}

export function buildUnitOfWorkAdapter(orm: Orm): UnitOfWorkAdapter | null {
  if (orm === 'Prisma') {
    const className = 'PrismaUnitOfWork';
    const prismaClientContent = `import { PrismaClient } from '@prisma/client';

// Single shared client: every generated Prisma<X>Repository imports this instead of
// instantiating its own PrismaClient, so PrismaUnitOfWork's $transaction(tx) and a repository's
// non-transactional calls are backed by the same connection pool.
export const prisma = new PrismaClient();
`;
    return {
      className,
      filename: `${className}.ts`,
      content: `import { Prisma } from '@prisma/client';
import { prisma } from './prismaClient.js';
import { IUnitOfWork } from '../../domain/ports/IUnitOfWork.js';

export class ${className} implements IUnitOfWork {
  execute<T>(work: (ctx: unknown) => Promise<T>): Promise<T> {
    return prisma.$transaction((tx: Prisma.TransactionClient) => work(tx));
  }
}
`,
      extraFiles: { 'prismaClient.ts': prismaClientContent },
    };
  }

  if (orm === 'Drizzle') {
    const className = 'DrizzleUnitOfWork';
    const drizzleClientContent = `import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { env } from '../config/env.js';

// Exported (not just \`db\`) so the graceful-shutdown handler in index.ts can close the
// underlying connection pool directly - drizzle's \`db\` wrapper has no .end()/.close() of its own.
export const queryClient = postgres(env.DATABASE_URL);

export const db = drizzle(queryClient);
`;
    return {
      className,
      filename: `${className}.ts`,
      content: `import { db } from './drizzleClient.js';
import { IUnitOfWork } from '../../domain/ports/IUnitOfWork.js';

export class ${className} implements IUnitOfWork {
  execute<T>(work: (ctx: unknown) => Promise<T>): Promise<T> {
    return db.transaction((tx) => work(tx));
  }
}
`,
      extraFiles: { 'drizzleClient.ts': drizzleClientContent },
    };
  }

  if (orm === 'Mongoose') {
    const className = 'MongooseUnitOfWork';
    return {
      className,
      filename: `${className}.ts`,
      content: `import mongoose from 'mongoose';
import { IUnitOfWork } from '../../domain/ports/IUnitOfWork.js';

export class ${className} implements IUnitOfWork {
  async execute<T>(work: (ctx: unknown) => Promise<T>): Promise<T> {
    const session = await mongoose.startSession();
    let result!: T;
    try {
      await session.withTransaction(async () => {
        result = await work(session);
      });
    } finally {
      session.endSession();
    }
    return result;
  }
}
`,
    };
  }

  return null;
}
