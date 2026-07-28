import { Auth, Framework } from './types.js';

export const ROUTE_MARKER = 'nodehexagen:route-injection-point';

export function buildRoutesIndex(framework: Framework, auth: Auth): string {
  // The `container` import (and, for Express, `asyncHandler`) is unused until the first
  // `gen:resource` call wires a resource route against it. The eslint-disable-line keeps a
  // freshly-scaffolded project (zero resources yet) lint-clean; once resources exist the import
  // becomes genuinely used and the disable comment is simply inert.
  const authImportLine =
    auth === 'JWT'
      ? `\nimport { authenticate } from '../middlewares/authMiddleware.js'; // eslint-disable-line @typescript-eslint/no-unused-vars\nimport { authorize } from '../middlewares/authorizeMiddleware.js'; // eslint-disable-line @typescript-eslint/no-unused-vars`
      : '';
  // Idempotency is opt-in per resource (gen:resource --idempotent), independent of auth/ORM, so
  // it's always imported here (like `container` above) with the same zero-resource eslint-disable.
  const idempotencyImportLine =
    framework === 'Fastify'
      ? `\nimport { idempotencyPreHandler, idempotencyOnSend } from '../middlewares/idempotencyMiddleware.js'; // eslint-disable-line @typescript-eslint/no-unused-vars`
      : `\nimport { idempotency } from '../middlewares/idempotencyMiddleware.js'; // eslint-disable-line @typescript-eslint/no-unused-vars`;

  if (framework === 'Fastify') {
    // FastifyRequest/FastifyReply are unused until the first gen:resource call needs them to type
    // a route's handler params (see buildRouteBlock in generate.ts) - eslint-disable keeps a
    // freshly-scaffolded project lint-clean in the meantime.
    const authRoutes =
      auth === 'JWT'
        ? `  server.post('/auth/register', (request: FastifyRequest, reply: FastifyReply) => container.cradle.authController.register(request, reply));
  server.post('/auth/login', (request: FastifyRequest, reply: FastifyReply) => container.cradle.authController.login(request, reply));

`
        : '';
    return `import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify'; // eslint-disable-line @typescript-eslint/no-unused-vars
import { container } from '../../di/container.js'; // eslint-disable-line @typescript-eslint/no-unused-vars${idempotencyImportLine}${authImportLine}
import { checkReadiness } from '../../health/readiness.js';

export async function registerRoutes(server: FastifyInstance) {
  server.get('/health', async () => ({ status: 'ok', architecture: 'hexagonal' }));
  server.get('/ready', async (request: FastifyRequest, reply: FastifyReply) => {
    const ready = await checkReadiness();
    return reply.status(ready ? 200 : 503).send({ status: ready ? 'ok' : 'error' });
  });

${authRoutes}  // ${ROUTE_MARKER} (DO NOT REMOVE THIS LINE)
}
`;
  }

  if (framework === 'Express') {
    const authRoutes =
      auth === 'JWT'
        ? `  app.post('/auth/register', asyncHandler((req, res) => container.cradle.authController.register(req, res)));
  app.post('/auth/login', asyncHandler((req, res) => container.cradle.authController.login(req, res)));

`
        : '';
    return `import { Express } from 'express';
import { container } from '../../di/container.js'; // eslint-disable-line @typescript-eslint/no-unused-vars
import { asyncHandler } from '../middlewares/asyncHandler.js'; // eslint-disable-line @typescript-eslint/no-unused-vars${idempotencyImportLine}${authImportLine}
import { checkReadiness } from '../../health/readiness.js';

export function registerRoutes(app: Express) {
  app.get('/health', (req, res) => res.json({ status: 'ok', architecture: 'hexagonal' }));
  app.get('/ready', asyncHandler(async (req, res) => {
    const ready = await checkReadiness();
    res.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'error' });
  }));

${authRoutes}  // ${ROUTE_MARKER} (DO NOT REMOVE THIS LINE)
}
`;
  }

  // Koa
  const authRoutes =
    auth === 'JWT'
      ? `  router.post('/auth/register', (ctx) => container.cradle.authController.register(ctx));
  router.post('/auth/login', (ctx) => container.cradle.authController.login(ctx));

`
      : '';
  return `import Router from 'koa-router';
import { container } from '../../di/container.js'; // eslint-disable-line @typescript-eslint/no-unused-vars${idempotencyImportLine}${authImportLine}
import { checkReadiness } from '../../health/readiness.js';

export function registerRoutes(router: Router) {
  router.get('/health', (ctx) => {
    ctx.body = { status: 'ok', architecture: 'hexagonal' };
  });
  router.get('/ready', async (ctx) => {
    const ready = await checkReadiness();
    ctx.status = ready ? 200 : 503;
    ctx.body = { status: ready ? 'ok' : 'error' };
  });

${authRoutes}  // ${ROUTE_MARKER} (DO NOT REMOVE THIS LINE)
}
`;
}
