import { Orm } from './types.js';

/** checkReadiness() backs GET /ready: unlike /health (always 200, proves the process is alive),
 * this proves the process can actually reach its database. */
export function buildReadinessCheck(orm: Orm): string {
  if (orm === 'Prisma') {
    return `import { prisma } from '../database/prismaClient.js';

export async function checkReadiness(): Promise<boolean> {
  try {
    await prisma.$queryRaw\`SELECT 1\`;
    return true;
  } catch {
    return false;
  }
}
`;
  }

  if (orm === 'Drizzle') {
    return `import { sql } from 'drizzle-orm';
import { db } from '../database/drizzleClient.js';

export async function checkReadiness(): Promise<boolean> {
  try {
    await db.execute(sql\`SELECT 1\`);
    return true;
  } catch {
    return false;
  }
}
`;
  }

  if (orm === 'Mongoose') {
    return `import mongoose from 'mongoose';

export async function checkReadiness(): Promise<boolean> {
  return mongoose.connection.readyState === 1;
}
`;
  }

  return `export async function checkReadiness(): Promise<boolean> {
  return true;
}
`;
}
