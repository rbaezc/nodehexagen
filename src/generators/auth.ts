import { Framework } from './types.js';

export const authPortContent = `export interface IAuthPort {
  sign(payload: Record<string, unknown>): string;
  verify<T = Record<string, unknown>>(token: string): T;
}
`;

export const unauthorizedExceptionContent = `import { DomainException } from './DomainException.js';

export class UnauthorizedException extends DomainException {
  constructor(message: string = 'Unauthorized') {
    super(message, 401);
    this.name = 'UnauthorizedException';
  }
}
`;

export const forbiddenExceptionContent = `import { DomainException } from './DomainException.js';

export class ForbiddenException extends DomainException {
  constructor(message: string = 'Forbidden') {
    super(message, 403);
    this.name = 'ForbiddenException';
  }
}
`;

/** Shape of the JWT payload set on the request by \`authenticate\` (see buildAuthMiddleware) and
 * read by \`authorize\` (see buildAuthorizeMiddleware) - kept in its own file since both
 * middlewares, generated separately, need the exact same shape. */
export const authenticatedUserTypeContent = `export interface AuthenticatedUser {
  sub: string;
  roles: string[];
}
`;

export const jwtAuthAdapterContent = `import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { IAuthPort } from '../../domain/ports/IAuthPort.js';
import { UnauthorizedException } from '../../domain/exceptions/UnauthorizedException.js';

export class JwtAuthAdapter implements IAuthPort {
  sign(payload: Record<string, unknown>): string {
    return jwt.sign(payload, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN } as jwt.SignOptions);
  }

  verify<T = Record<string, unknown>>(token: string): T {
    try {
      return jwt.verify(token, env.JWT_SECRET) as T;
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
  }
}
`;

export function buildAuthMiddleware(framework: Framework): string {
  if (framework === 'Fastify') {
    return `import { FastifyRequest } from 'fastify';
import { container } from '../../di/container.js';
import { UnauthorizedException } from '../../../domain/exceptions/UnauthorizedException.js';
import { AuthenticatedUser } from '../../../domain/ports/AuthenticatedUser.js';

export async function authenticate(request: FastifyRequest) {
  const authHeader = request.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    throw new UnauthorizedException('Missing bearer token');
  }
  const token = authHeader.slice('Bearer '.length);
  const payload = container.cradle.authService.verify<AuthenticatedUser>(token);
  (request as FastifyRequest & { user: AuthenticatedUser }).user = payload;
}
`;
  }

  if (framework === 'Express') {
    return `import { NextFunction, Request, Response } from 'express';
import { container } from '../../di/container.js';
import { UnauthorizedException } from '../../../domain/exceptions/UnauthorizedException.js';
import { AuthenticatedUser } from '../../../domain/ports/AuthenticatedUser.js';

export function authenticate(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return next(new UnauthorizedException('Missing bearer token'));
  }
  const token = authHeader.slice('Bearer '.length);
  try {
    const payload = container.cradle.authService.verify<AuthenticatedUser>(token);
    (req as Request & { user: AuthenticatedUser }).user = payload;
    next();
  } catch (err) {
    next(err);
  }
}
`;
  }

  // Koa
  return `import { Context, Next } from 'koa';
import { container } from '../../di/container.js';
import { UnauthorizedException } from '../../../domain/exceptions/UnauthorizedException.js';
import { AuthenticatedUser } from '../../../domain/ports/AuthenticatedUser.js';

export async function authenticate(ctx: Context, next: Next) {
  const authHeader = ctx.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    throw new UnauthorizedException('Missing bearer token');
  }
  const token = authHeader.slice('Bearer '.length);
  const payload = container.cradle.authService.verify<AuthenticatedUser>(token);
  (ctx.state as { user: AuthenticatedUser }).user = payload;
  await next();
}
`;
}

/** `authorize(...roles)` runs after `authenticate` (which sets `request.user`/`req.user`/
 * `ctx.state.user`) and rejects with 403 unless the token's roles intersect the required ones. */
export function buildAuthorizeMiddleware(framework: Framework): string {
  if (framework === 'Fastify') {
    return `import { FastifyRequest } from 'fastify';
import { ForbiddenException } from '../../../domain/exceptions/ForbiddenException.js';
import { AuthenticatedUser } from '../../../domain/ports/AuthenticatedUser.js';

export function authorize(...roles: string[]) {
  return async (request: FastifyRequest) => {
    const user = (request as FastifyRequest & { user?: AuthenticatedUser }).user;
    if (!user || !roles.some((role) => user.roles.includes(role))) {
      throw new ForbiddenException(\`Requires one of roles: \${roles.join(', ')}\`);
    }
  };
}
`;
  }

  if (framework === 'Express') {
    return `import { NextFunction, Request, Response } from 'express';
import { ForbiddenException } from '../../../domain/exceptions/ForbiddenException.js';
import { AuthenticatedUser } from '../../../domain/ports/AuthenticatedUser.js';

export function authorize(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = (req as Request & { user?: AuthenticatedUser }).user;
    if (!user || !roles.some((role) => user.roles.includes(role))) {
      return next(new ForbiddenException(\`Requires one of roles: \${roles.join(', ')}\`));
    }
    next();
  };
}
`;
  }

  // Koa
  return `import { Context, Next } from 'koa';
import { ForbiddenException } from '../../../domain/exceptions/ForbiddenException.js';
import { AuthenticatedUser } from '../../../domain/ports/AuthenticatedUser.js';

export function authorize(...roles: string[]) {
  return async (ctx: Context, next: Next) => {
    const user = (ctx.state as { user?: AuthenticatedUser }).user;
    if (!user || !roles.some((role) => user.roles.includes(role))) {
      throw new ForbiddenException(\`Requires one of roles: \${roles.join(', ')}\`);
    }
    await next();
  };
}
`;
}
