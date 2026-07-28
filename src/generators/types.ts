export type Framework = 'Fastify' | 'Express' | 'Koa';
export type Orm = 'Prisma' | 'Drizzle' | 'Mongoose' | 'None';
export type Validation = 'Zod' | 'ClassValidator' | 'None';
export type Auth = 'JWT' | 'None';

export interface ProjectChoices {
  framework: Framework;
  orm: Orm;
  validation: Validation;
  auth: Auth;
}

export interface ParsedField {
  name: string;
  type: string;
}
