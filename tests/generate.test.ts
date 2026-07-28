import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { generateCommand } from '../src/commands/generate.js';

const CONTAINER_STUB = `import { createContainer, InjectionMode, asClass } from 'awilix';
// nodehexagen:import-injection-point (DO NOT REMOVE THIS LINE)

export interface ICradle {
  // nodehexagen:cradle-injection-point (DO NOT REMOVE THIS LINE)
}

export const container = createContainer<ICradle>({
  injectionMode: InjectionMode.CLASSIC,
});

export function registerDependencies() {
  // nodehexagen:register-injection-point (DO NOT REMOVE THIS LINE)
}
`;

const ROUTES_STUB = `import { Express } from 'express';
import { container } from '../../di/container.js'; // eslint-disable-line @typescript-eslint/no-unused-vars
import { asyncHandler } from '../middlewares/asyncHandler.js'; // eslint-disable-line @typescript-eslint/no-unused-vars

export function registerRoutes(app: Express) {
  app.get('/health', (req, res) => res.json({ status: 'ok' }));

  // nodehexagen:route-injection-point (DO NOT REMOVE THIS LINE)
}
`;

/**
 * Regression coverage for a real bug: awilix's InjectionMode.CLASSIC resolves constructor
 * dependencies by parsing parameter NAMES and looking them up in the DI container's cradle.
 * Generated classes must therefore name their constructor parameters to exactly match the cradle
 * keys container.ts registers them under - a generic name like `repository` or `createUseCase`
 * compiles fine but throws AwilixResolutionError at request time, since nothing is ever registered
 * under that literal name.
 */
describe('generateCommand (Express, ORM: None)', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nodehexagen-generate-'));
    await fs.outputJson(path.join(tmpDir, 'package.json'), {
      name: 'fixture-project',
      nodehexagen: { framework: 'Express', orm: 'None', validation: 'None', auth: 'None' },
    });
    await fs.ensureDir(path.join(tmpDir, 'src/infrastructure/di'));
    await fs.outputFile(path.join(tmpDir, 'src/infrastructure/di/container.ts'), CONTAINER_STUB);
    await fs.ensureDir(path.join(tmpDir, 'src/infrastructure/http/routes'));
    await fs.outputFile(path.join(tmpDir, 'src/infrastructure/http/routes/index.ts'), ROUTES_STUB);
  });

  afterEach(async () => {
    await fs.remove(tmpDir);
  });

  async function runGenerate(resource: string, fields: string[]) {
    const originalCwd = process.cwd();
    process.chdir(tmpDir);
    try {
      await generateCommand(resource, fields);
    } finally {
      process.chdir(originalCwd);
    }
  }

  it('names the controller constructor params after the container cradle keys it will resolve', async () => {
    await runGenerate('Widget', ['name:string']);

    const controller = await fs.readFile(
      path.join(tmpDir, 'src/infrastructure/http/controllers/WidgetController.ts'),
      'utf-8',
    );

    expect(controller).toContain('private readonly createWidgetUseCase: CreateWidgetUseCase');
    expect(controller).toContain('private readonly getWidgetUseCase: GetWidgetUseCase');
    expect(controller).toContain('private readonly listWidgetUseCase: ListWidgetUseCase');
    expect(controller).toContain('this.createWidgetUseCase.execute(');
    expect(controller).toContain('this.getWidgetUseCase.execute(');
    expect(controller).toContain('this.listWidgetUseCase.execute(');
    // The bug this guards against: generic, unprefixed param names that don't match any cradle key.
    expect(controller).not.toMatch(/private readonly createUseCase:/);
    expect(controller).not.toMatch(/private readonly getUseCase:/);
    expect(controller).not.toMatch(/private readonly listUseCase:/);
  });

  it('names each use case constructor param after the repository cradle key', async () => {
    await runGenerate('Widget', ['name:string']);

    const useCases = await fs.readFile(
      path.join(tmpDir, 'src/application/usecases/widget/CreateWidgetUseCase.ts'),
      'utf-8',
    );

    expect(useCases).toContain('private readonly widgetRepository: IWidgetRepository');
    expect(useCases).not.toMatch(/private readonly repository:/);
  });

  it("container.ts registers exactly the cradle keys the controller and use cases expect", async () => {
    await runGenerate('Widget', ['name:string']);

    const container = await fs.readFile(path.join(tmpDir, 'src/infrastructure/di/container.ts'), 'utf-8');

    for (const key of [
      'widgetRepository',
      'createWidgetUseCase',
      'getWidgetUseCase',
      'listWidgetUseCase',
      'widgetController',
    ]) {
      expect(container).toContain(`${key}:`);
    }
  });

  it('generates a paginated findAll on the repository port and InMemory repository', async () => {
    await runGenerate('Widget', ['name:string']);

    const port = await fs.readFile(path.join(tmpDir, 'src/domain/repositories/IWidgetRepository.ts'), 'utf-8');
    expect(port).toContain('findAll(params?: PaginationParams, ctx?: unknown): Promise<PaginatedResult<Widget>>');

    const inMemory = await fs.readFile(
      path.join(tmpDir, 'src/infrastructure/database/InMemoryWidgetRepository.ts'),
      'utf-8',
    );
    expect(inMemory).toContain('total: all.length');
  });

  it('wires a GET list route alongside get/create', async () => {
    await runGenerate('Widget', ['name:string']);

    const routes = await fs.readFile(path.join(tmpDir, 'src/infrastructure/http/routes/index.ts'), 'utf-8');
    expect(routes).toContain(".list(req, res)");
    expect(routes).toContain("app.get('/widgets'");
  });
});
