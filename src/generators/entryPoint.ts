import { Framework, Orm, ProjectChoices } from './types.js';

/** Per-ORM import + disconnect snippet the graceful-shutdown handler needs. */
function dbShutdown(orm: Orm): { importLine: string; disconnectExpr: string } | null {
  if (orm === 'Prisma') {
    return { importLine: `import { prisma } from './infrastructure/database/prismaClient.js';`, disconnectExpr: 'await prisma.$disconnect();' };
  }
  if (orm === 'Drizzle') {
    return { importLine: `import { queryClient } from './infrastructure/database/drizzleClient.js';`, disconnectExpr: 'await queryClient.end();' };
  }
  if (orm === 'Mongoose') {
    return { importLine: `import mongoose from 'mongoose';`, disconnectExpr: 'await mongoose.disconnect();' };
  }
  return null;
}

/** package.json dependency entries for security middleware, always added regardless of user choice. */
export function securityDependencies(framework: Framework): Record<string, string> {
  if (framework === 'Fastify') {
    return {
      '@fastify/helmet': '^11.1.1',
      '@fastify/rate-limit': '^9.1.0',
      '@fastify/cors': '^9.0.1',
    };
  }
  if (framework === 'Express') {
    return {
      helmet: '^7.1.0',
      'express-rate-limit': '^7.2.0',
      cors: '^2.8.5',
    };
  }
  return {
    'koa-helmet': '^7.0.2',
    'koa-ratelimit': '^5.1.0',
    '@koa/cors': '^5.0.0',
  };
}

export function buildIndexTs(choices: ProjectChoices): string {
  const { framework, orm, validation } = choices;
  const reflectImport = validation === 'ClassValidator' ? `import 'reflect-metadata';\n` : '';
  const db = dbShutdown(orm);
  const dbImportLine = db ? `\n${db.importLine}` : '';
  const dbDisconnectLine = db ? `\n    ${db.disconnectExpr}` : '';

  if (framework === 'Fastify') {
    return `${reflectImport}import 'dotenv/config';
import { randomUUID } from 'crypto';
import Fastify from 'fastify';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import cors from '@fastify/cors';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { env } from './infrastructure/config/env.js';
import { loggerOptions } from './infrastructure/logging/logger.js';
import { errorHandler } from './infrastructure/http/middlewares/errorHandler.js';
import { registerRoutes } from './infrastructure/http/routes/index.js';
import { registerDependencies } from './infrastructure/di/container.js';${dbImportLine}

registerDependencies();

const server = Fastify({
  logger: loggerOptions,
  genReqId: (request) => (request.headers['x-request-id'] as string) || randomUUID(),
  bodyLimit: env.BODY_LIMIT_BYTES,
});
server.setErrorHandler(errorHandler);
server.addHook('onSend', async (request, reply, payload) => {
  reply.header('x-request-id', request.id);
  return payload;
});

const start = async () => {
  try {
    await server.register(helmet);
    await server.register(rateLimit, { max: env.RATE_LIMIT_MAX, timeWindow: env.RATE_LIMIT_WINDOW_MS });
    await server.register(cors, { origin: env.CORS_ORIGIN ? env.CORS_ORIGIN.split(',') : true });
    await server.register(swagger, {
      openapi: { info: { title: 'API', version: '1.0.0' } },
    });
    await server.register(swaggerUi, { routePrefix: '/docs' });
    await registerRoutes(server);

    await server.listen({ port: env.PORT, host: '0.0.0.0' });
  } catch (err) {
    server.log.error(err);
    process.exit(1);
  }
};

start();

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  server.log.info(\`Received \${signal}, shutting down...\`);
  const forceExit = setTimeout(() => process.exit(1), 10_000).unref();
  try {
    await server.close();${dbDisconnectLine}
    clearTimeout(forceExit);
    process.exit(0);
  } catch (err) {
    server.log.error(err);
    process.exit(1);
  }
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
`;
  }

  if (framework === 'Express') {
    return `${reflectImport}import 'dotenv/config';
import { randomUUID } from 'crypto';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import cors from 'cors';
import { pinoHttp } from 'pino-http';
import { env } from './infrastructure/config/env.js';
import { logger } from './infrastructure/logging/logger.js';
import { errorHandler } from './infrastructure/http/middlewares/errorHandler.js';
import { registerRoutes } from './infrastructure/http/routes/index.js';
import { registerDependencies } from './infrastructure/di/container.js';${dbImportLine}

registerDependencies();

const app = express();
app.use(
  pinoHttp({
    logger,
    genReqId: (req, res) => {
      const id = (req.headers['x-request-id'] as string) || randomUUID();
      res.setHeader('x-request-id', id);
      return id;
    },
  }),
);
app.use(helmet());
app.use(rateLimit({ windowMs: env.RATE_LIMIT_WINDOW_MS, max: env.RATE_LIMIT_MAX }));
app.use(cors({ origin: env.CORS_ORIGIN ? env.CORS_ORIGIN.split(',') : '*' }));
app.use(express.json({ limit: env.BODY_LIMIT_BYTES }));

registerRoutes(app);

app.use(errorHandler);

const server = app.listen(env.PORT, () => {
  logger.info(\`Server listening on port \${env.PORT}\`);
});

let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(\`Received \${signal}, shutting down...\`);
  const forceExit = setTimeout(() => process.exit(1), 10_000).unref();
  server.close(async (err) => {
    try {
      if (err) throw err;${dbDisconnectLine}
      clearTimeout(forceExit);
      process.exit(0);
    } catch (closeErr) {
      logger.error(closeErr);
      process.exit(1);
    }
  });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
`;
  }

  // Koa
  return `${reflectImport}import 'dotenv/config';
import { randomUUID } from 'crypto';
import type { IncomingMessage } from 'http';
import Koa from 'koa';
import Router from 'koa-router';
import bodyParser from 'koa-bodyparser';
import helmet from 'koa-helmet';
import ratelimit from 'koa-ratelimit';
import cors from '@koa/cors';
import koaPinoLogger from 'koa-pino-logger';
import { env } from './infrastructure/config/env.js';
import { logger } from './infrastructure/logging/logger.js';
import { errorHandler } from './infrastructure/http/middlewares/errorHandler.js';
import { registerRoutes } from './infrastructure/http/routes/index.js';
import { registerDependencies } from './infrastructure/di/container.js';${dbImportLine}

registerDependencies();

const app = new Koa();
const router = new Router();

app.use(errorHandler());
app.use(
  koaPinoLogger({
    logger,
    genReqId: (req: IncomingMessage) => (req.headers['x-request-id'] as string) || randomUUID(),
  }),
);
app.use(async (ctx, next) => {
  ctx.set('x-request-id', ctx.req.id as string);
  await next();
});
app.use(helmet());
// @koa/cors' origin option takes a single string (or a function), not a list — CORS_ORIGIN's
// first comma-separated value is used; switch to a function if you need to allow several origins.
app.use(cors({ origin: env.CORS_ORIGIN ? env.CORS_ORIGIN.split(',')[0] : '*' }));
app.use(
  ratelimit({
    driver: 'memory',
    db: new Map(),
    duration: env.RATE_LIMIT_WINDOW_MS,
    max: env.RATE_LIMIT_MAX,
  }),
);
app.use(bodyParser({ jsonLimit: String(env.BODY_LIMIT_BYTES) }));

registerRoutes(router);
app.use(router.routes());
app.use(router.allowedMethods());

const server = app.listen(env.PORT, () => {
  logger.info(\`Server listening on port \${env.PORT}\`);
});

let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(\`Received \${signal}, shutting down...\`);
  const forceExit = setTimeout(() => process.exit(1), 10_000).unref();
  server.close(async (err) => {
    try {
      if (err) throw err;${dbDisconnectLine}
      clearTimeout(forceExit);
      process.exit(0);
    } catch (closeErr) {
      logger.error(closeErr);
      process.exit(1);
    }
  });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
`;
}
