# NodeHexaGen 🛡️

Enterprise-grade Hexagonal (Ports & Adapters) Architecture scaffolding for Node.js + TypeScript.

[![Architecture: Hexagonal](https://img.shields.io/badge/Architecture-Hexagonal-blueviolet)](https://github.com/rbaezc/nodehexagen)
[![TypeScript: 5.0+](https://img.shields.io/badge/TypeScript-5.0%2B-blue)](https://github.com/rbaezc/nodehexagen)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/rbaezc/nodehexagen/blob/main/LICENSE)

---

## Why NodeHexaGen?

Node.js projects tend to turn into a "Big Ball of Mud" as they grow, with framework code bleeding into business logic. NodeHexaGen scaffolds a strict **Ports & Adapters** layout — domain, application, and infrastructure kept apart — with the production-grade concerns (auth, transactions, observability, testing) already wired in, not left as an exercise for later.

- **Framework agnostic**: Fastify, Express, or Koa.
- **ORM agnostic**: Prisma, Drizzle, Mongoose, or none (bring your own adapter).
- **Validation agnostic**: Zod, class-validator, or none.
- **Real transactions**: repositories accept a unit-of-work transaction handle, not just a promise that atomicity happens.
- **Real auth**: JWT login/register out of the box, with role-based route protection.
- **Real tests**: generated integration tests run against actual databases in Docker via testcontainers, not mocks.

---

## Quick Start

```bash
npx nodehexagen init MyApi
# interactive prompts for framework / ORM / validation / auth,
# or skip them with flags:
npx nodehexagen init MyApi --framework Fastify --orm Prisma --validation Zod --auth JWT

cd MyApi
npm run dev
```

Generate a full vertical slice (entity, port, repository, DTO, use cases, controller, routes, unit test, and — if an ORM is configured — an integration test):

```bash
npx nodehexagen gen:resource Product name:string price:number
```

Protect a resource's routes behind JWT + role checks:

```bash
npx nodehexagen gen:resource Product name:string price:number --protect --roles admin,editor
```

Make a resource's create endpoint safe to retry (client sends an `Idempotency-Key` header):

```bash
npx nodehexagen gen:resource Order total:number --idempotent
```

> `--protect` requires the project was initialized with `--auth JWT`. Since `init` already scaffolds
> a `User` entity/repository for auth, avoid naming a resource `User` in the same project.

---

## What gets generated

### Every project, regardless of choices
- **Fail-fast environment validation** (`src/infrastructure/config/env.ts`, Zod-backed) — the process refuses to start with missing/invalid config instead of silently falling back to unsafe defaults.
- **Structured logging** (pino) shared across all three frameworks, with redaction of common secret-shaped fields (`authorization`, `cookie`, `password`, `token`) and a correlation ID (`x-request-id`) echoed on every response.
- **Security middleware**: helmet, rate limiting, and CORS, all env-configurable.
- **Pagination**: every generated resource gets a `GET /xs?page=&pageSize=` list endpoint.
- **Idempotency infrastructure**: a pluggable `IIdempotencyStore` (in-memory by default), opt-in per resource.
- **Health & readiness**: `GET /health` (liveness) and `GET /ready` (checks the real DB connection when an ORM is configured).
- **Graceful shutdown**: `SIGTERM`/`SIGINT` stop accepting new connections, disconnect the database, and exit cleanly (with a timeout fallback).
- **Docker**: `Dockerfile` + `docker-compose.yml`, matching the chosen ORM's database (or none).
- **CI**: a GitHub Actions workflow (lint, build, unit tests, `npm audit`, and integration tests when an ORM is present).
- **DI container** (awilix), auto-wired by `gen:resource` for every new resource.

### When an ORM is chosen (Prisma / Drizzle / Mongoose)
- Repositories accept an optional transaction handle on every method, so a hand-written multi-repository use case can run atomically:
  ```ts
  await unitOfWork.execute(async (tx) => {
    await accountRepository.save(debited, tx);
    await accountRepository.save(credited, tx);
  });
  ```
- **Real integration tests**: `gen:resource` also writes a testcontainers-backed test that exercises the actual repository against a real, disposable database — including a rollback test that proves the unit of work is genuinely atomic. Run them with:
  ```bash
  npm run test:integration   # spins up Postgres/MongoDB in Docker, runs, tears down
  ```
  (Requires Docker. `npm test`/`npm run test:unit` stays fast and Docker-free.)

### When JWT auth is chosen
- A full login/register vertical slice: `User` entity + repository, password hashing (bcrypt), `POST /auth/register`, `POST /auth/login` issuing a signed JWT with the user's roles.
- `authenticate` (validates the bearer token) and `authorize(...roles)` (checks role membership) middleware, ready to attach to any route via `gen:resource --protect --roles <a,b>`.

### Fastify only
- OpenAPI docs auto-registered at `GET /docs`.

---

## CLI Reference

### `nodehexagen init <name>`
| Flag | Values |
|---|---|
| `--framework` | `Fastify` \| `Express` \| `Koa` |
| `--orm` | `Prisma` \| `Drizzle` \| `Mongoose` \| `None` |
| `--validation` | `Zod` \| `ClassValidator` \| `None` |
| `--auth` | `JWT` \| `None` |

Any flag left unset falls back to an interactive prompt.

### `nodehexagen gen:resource <Name> [field:type ...]`
| Flag | Description |
|---|---|
| `--protect` | Require a valid JWT to hit this resource's routes (needs `--auth JWT` at `init` time). |
| `--roles <a,b>` | Comma-separated roles required when `--protect` is set. |
| `--idempotent` | Cache the create (`POST`) route's response by `Idempotency-Key` header. |

---

## Project Layout

```
src/
  domain/            # Entities, repository ports, domain exceptions - zero framework/ORM imports
  application/        # Use cases, DTOs
  infrastructure/
    http/            # Controllers, routes, middlewares
    database/        # Repository adapters (Prisma/Drizzle/Mongoose/InMemory)
    di/              # awilix container
    config/          # env.ts, idempotency config
    logging/         # shared pino instance
    health/          # readiness check
tests/
  unit/              # fast, no external dependencies
  integration/       # testcontainers-backed, requires Docker
```

---

## License

MIT. Developed by **rbaezc**, licensed to **Vortex Solutions**.
