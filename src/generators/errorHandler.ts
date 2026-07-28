import { Framework } from './types.js';

export function buildErrorHandler(framework: Framework): string {
  if (framework === 'Fastify') {
    return `import { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { DomainException } from '../../../domain/exceptions/DomainException.js';

export function errorHandler(error: FastifyError, request: FastifyRequest, reply: FastifyReply) {
  if (error instanceof DomainException) {
    return reply.status(error.statusCode).send({ error: error.message, requestId: request.id });
  }
  request.log.error(error);
  return reply.status(500).send({ error: 'Internal Server Error', requestId: request.id });
}
`;
  }

  if (framework === 'Express') {
    return `import { NextFunction, Request, Response } from 'express';
import { DomainException } from '../../../domain/exceptions/DomainException.js';

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: Error, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof DomainException) {
    return res.status(err.statusCode).json({ error: err.message, requestId: req.id });
  }
  req.log.error(err);
  res.status(500).json({ error: 'Internal Server Error', requestId: req.id });
}
`;
  }

  // Koa
  return `import { Context, Next } from 'koa';
import { DomainException } from '../../../domain/exceptions/DomainException.js';

export function errorHandler() {
  return async (ctx: Context, next: Next) => {
    try {
      await next();
    } catch (err) {
      const requestId = ctx.req.id as string;
      if (err instanceof DomainException) {
        ctx.status = err.statusCode;
        ctx.body = { error: err.message, requestId };
        return;
      }
      ctx.log.error(err);
      ctx.status = 500;
      ctx.body = { error: 'Internal Server Error', requestId };
    }
  };
}
`;
}

/** Express only: Express 4 does not forward rejected promises to error middleware on its own. */
export const asyncHandlerContent = `import { NextFunction, Request, RequestHandler, Response } from 'express';

export const asyncHandler =
  (fn: RequestHandler) => (req: Request, res: Response, next: NextFunction) =>
    Promise.resolve(fn(req, res, next)).catch(next);
`;
