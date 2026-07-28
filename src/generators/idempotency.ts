import { Framework } from './types.js';

export const idempotencyStorePortContent = `export interface CachedResponse {
  status: number;
  body: unknown;
}

export interface IIdempotencyStore {
  get(key: string): Promise<CachedResponse | null>;
  set(key: string, value: CachedResponse, ttlMs: number): Promise<void>;
}
`;

export const inMemoryIdempotencyStoreContent = `import { CachedResponse, IIdempotencyStore } from '../../domain/ports/IIdempotencyStore.js';

interface Entry {
  value: CachedResponse;
  expiresAt: number;
}

export class InMemoryIdempotencyStore implements IIdempotencyStore {
  private readonly items = new Map<string, Entry>();

  async get(key: string): Promise<CachedResponse | null> {
    const entry = this.items.get(key);
    if (!entry) return null;
    if (entry.expiresAt < Date.now()) {
      this.items.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: CachedResponse, ttlMs: number): Promise<void> {
    this.items.set(key, { value, expiresAt: Date.now() + ttlMs });
  }
}
`;

/** Generated once at init as src/infrastructure/config/idempotency.ts. 24h: long enough to absorb
 * client retries after a dropped connection, short enough that the default in-memory store
 * doesn't grow unbounded within a single process lifetime. */
export const idempotencyConfigContent = `export const IDEMPOTENCY_TTL_MS = 86_400_000;
`;

function cacheKeyExpr(framework: Framework): string {
  const userExpr = {
    Fastify: `(request as FastifyRequest & { user?: { sub: string } }).user?.sub`,
    Express: `(req as Request & { user?: { sub: string } }).user?.sub`,
    Koa: `(ctx.state as { user?: { sub: string } }).user?.sub`,
  }[framework];
  return `\`\${${userExpr} ?? 'anon'}:\${key}\``;
}

export function buildIdempotencyMiddleware(framework: Framework): string {
  if (framework === 'Fastify') {
    return `import { FastifyRequest, FastifyReply } from 'fastify';
import { container } from '../../di/container.js';
import { IDEMPOTENCY_TTL_MS } from '../../config/idempotency.js';

/** Runs as a preHandler: short-circuits with the cached response if this Idempotency-Key was
 * already seen for this identity; otherwise lets the request through to the real handler.
 * Must \`return\` the result of reply.send() (not call it as a bare statement) - Fastify only
 * recognizes the request as "already answered" and skips the route handler when the preHandler's
 * settled promise resolves to that send() call directly. */
export async function idempotencyPreHandler(request: FastifyRequest, reply: FastifyReply) {
  const key = request.headers['idempotency-key'] as string | undefined;
  if (!key) return;
  const cacheKey = ${cacheKeyExpr('Fastify')};
  const cached = await container.cradle.idempotencyStore.get(cacheKey);
  if (cached) {
    return reply.status(cached.status).send(cached.body);
  }
}

/** Runs as onSend: records the response that was actually sent so a retry with the same
 * Idempotency-Key replays it instead of re-running the handler. */
export async function idempotencyOnSend(request: FastifyRequest, reply: FastifyReply, payload: unknown) {
  const key = request.headers['idempotency-key'] as string | undefined;
  if (key && reply.statusCode < 500) {
    const cacheKey = ${cacheKeyExpr('Fastify')};
    let body: unknown = payload;
    if (typeof payload === 'string') {
      try {
        body = JSON.parse(payload);
      } catch {
        // Non-JSON payload (e.g. already-serialized text) - cache the raw string.
      }
    }
    await container.cradle.idempotencyStore.set(cacheKey, { status: reply.statusCode, body }, IDEMPOTENCY_TTL_MS);
  }
  return payload;
}
`;
  }

  if (framework === 'Express') {
    return `import { NextFunction, Request, Response } from 'express';
import { container } from '../../di/container.js';
import { IDEMPOTENCY_TTL_MS } from '../../config/idempotency.js';

export async function idempotency(req: Request, res: Response, next: NextFunction) {
  const key = req.headers['idempotency-key'] as string | undefined;
  if (!key) return next();

  const cacheKey = ${cacheKeyExpr('Express')};
  const cached = await container.cradle.idempotencyStore.get(cacheKey);
  if (cached) {
    return res.status(cached.status).json(cached.body);
  }

  const originalJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    if (res.statusCode < 500) {
      void container.cradle.idempotencyStore.set(cacheKey, { status: res.statusCode, body }, IDEMPOTENCY_TTL_MS);
    }
    return originalJson(body);
  }) as Response['json'];

  next();
}
`;
  }

  // Koa
  return `import { Context, Next } from 'koa';
import { container } from '../../di/container.js';
import { IDEMPOTENCY_TTL_MS } from '../../config/idempotency.js';

export async function idempotency(ctx: Context, next: Next) {
  const key = ctx.headers['idempotency-key'] as string | undefined;
  if (!key) {
    await next();
    return;
  }

  const cacheKey = ${cacheKeyExpr('Koa')};
  const cached = await container.cradle.idempotencyStore.get(cacheKey);
  if (cached) {
    ctx.status = cached.status;
    ctx.body = cached.body;
    return;
  }

  await next();
  if (ctx.status < 500) {
    await container.cradle.idempotencyStore.set(cacheKey, { status: ctx.status, body: ctx.body }, IDEMPOTENCY_TTL_MS);
  }
}
`;
}
