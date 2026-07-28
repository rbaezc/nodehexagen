# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-07-28
### Added
- Fail-fast environment validation (Zod-backed `env.ts`) instead of silent unsafe defaults.
- Structured logging (pino) across all three frameworks, with secret redaction and `x-request-id` correlation.
- Transaction-aware repositories: every generated repository method accepts an optional unit-of-work handle, so hand-written multi-repository use cases can run atomically.
- Pagination on every generated resource's list endpoint (`GET /xs?page=&pageSize=`).
- Full JWT auth vertical slice: `User` entity/repository, password hashing, `POST /auth/register` and `POST /auth/login`.
- Role-based route protection: `gen:resource --protect --roles <a,b>`.
- Idempotency support: `gen:resource --idempotent` caches a resource's create response by `Idempotency-Key`.
- Health (`/health`) and readiness (`/ready`, checks the real DB connection) endpoints, plus graceful shutdown on `SIGTERM`/`SIGINT`.
- Real integration tests: `gen:resource` generates a testcontainers-backed test per ORM (Prisma/Drizzle/Mongoose) that proves repository CRUD and unit-of-work rollback against an actual disposable database (`npm run test:integration`).
- OpenAPI docs registered at `/docs` for Fastify projects.
- CI: `npm audit` step, plus an integration-test step when an ORM is configured.

### Fixed
- Dependency injection: generated controllers/use cases now name constructor parameters to match their container registration exactly - awilix's `InjectionMode.CLASSIC` resolves by parameter name, so a mismatch previously threw `AwilixResolutionError` at request time for every generated resource.
- Several incorrect relative import paths in generated files that only surfaced once the generated project was actually compiled end-to-end.
- Removed the Handlebars dependency in favor of plain TypeScript template literals.
- Migrated generated projects' ESLint config to flat config (ESLint 9), matching this repo's own tooling.

## [0.1.0] - 2026-04-27
### Added
- Initial release of `NodeHexaGen` framework-agnostic CLI.
- Hexagonal Architecture scaffolding engine for Node.js.
- `init` command with support for **Fastify**, **Express**, and **Koa**.
- `gen:resource` command to generate Domain, Application, and Infrastructure layers.
- Strict TypeScript configuration.
- Base integration tests and linting setup.
