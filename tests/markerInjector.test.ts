import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { injectAtMarker } from '../src/utils/markerInjector.js';

describe('markerInjector', () => {
  let tmpDir: string;
  let filePath: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nodehexagen-marker-'));
    filePath = path.join(tmpDir, 'container.ts');
  });

  afterEach(async () => {
    await fs.remove(tmpDir);
  });

  it('inserts a new block before the marker line and preserves the marker', async () => {
    await fs.writeFile(
      filePath,
      ['export function registerDependencies() {', '  // nodehexagen:register-injection-point (DO NOT REMOVE THIS LINE)', '}', ''].join('\n'),
    );

    const result = await injectAtMarker({
      filePath,
      marker: 'nodehexagen:register-injection-point',
      resourceId: 'Product',
      content: 'productRepository: asClass(PrismaProductRepository).singleton(),',
    });

    expect(result.injected).toBe(true);
    const updated = await fs.readFile(filePath, 'utf-8');
    expect(updated).toContain('productRepository: asClass(PrismaProductRepository).singleton(),');
    expect(updated).toContain('// nodehexagen:register-injection-point (DO NOT REMOVE THIS LINE)');
    const markerIdx = updated.indexOf('// nodehexagen:register-injection-point');
    const contentIdx = updated.indexOf('productRepository:');
    expect(contentIdx).toBeLessThan(markerIdx);
  });

  it('is idempotent: re-running for the same resourceId replaces in place instead of duplicating', async () => {
    await fs.writeFile(
      filePath,
      ['export function registerDependencies() {', '  // nodehexagen:register-injection-point (DO NOT REMOVE THIS LINE)', '}', ''].join('\n'),
    );

    await injectAtMarker({
      filePath,
      marker: 'nodehexagen:register-injection-point',
      resourceId: 'Product',
      content: 'productRepository: asClass(PrismaProductRepository).singleton(),',
    });

    await injectAtMarker({
      filePath,
      marker: 'nodehexagen:register-injection-point',
      resourceId: 'Product',
      content: 'productRepository: asClass(PrismaProductRepository).singleton(),\nproductController: asClass(ProductController).singleton(),',
    });

    const updated = await fs.readFile(filePath, 'utf-8');
    const occurrences = updated.split('productRepository: asClass(PrismaProductRepository).singleton(),').length - 1;
    expect(occurrences).toBe(1);
    expect(updated).toContain('productController: asClass(ProductController).singleton(),');
  });

  it('supports multiple resources coexisting without clobbering each other', async () => {
    await fs.writeFile(
      filePath,
      ['export function registerDependencies() {', '  // nodehexagen:register-injection-point (DO NOT REMOVE THIS LINE)', '}', ''].join('\n'),
    );

    await injectAtMarker({
      filePath,
      marker: 'nodehexagen:register-injection-point',
      resourceId: 'Product',
      content: 'productRepository: asClass(PrismaProductRepository).singleton(),',
    });
    await injectAtMarker({
      filePath,
      marker: 'nodehexagen:register-injection-point',
      resourceId: 'Order',
      content: 'orderRepository: asClass(PrismaOrderRepository).singleton(),',
    });

    const updated = await fs.readFile(filePath, 'utf-8');
    expect(updated).toContain('productRepository: asClass(PrismaProductRepository).singleton(),');
    expect(updated).toContain('orderRepository: asClass(PrismaOrderRepository).singleton(),');
    expect(updated.indexOf('productRepository:')).toBeLessThan(updated.indexOf('orderRepository:'));
    expect(updated).toContain('// nodehexagen:register-injection-point (DO NOT REMOVE THIS LINE)');
  });

  it('preserves manual edits made between the markers', async () => {
    await fs.writeFile(
      filePath,
      ['export function registerDependencies() {', '  // nodehexagen:register-injection-point (DO NOT REMOVE THIS LINE)', '}', ''].join('\n'),
    );

    await injectAtMarker({
      filePath,
      marker: 'nodehexagen:register-injection-point',
      resourceId: 'Product',
      content: 'productRepository: asClass(PrismaProductRepository).singleton(),',
    });

    let updated = await fs.readFile(filePath, 'utf-8');
    updated = updated.replace(
      '// nodehexagen:register-injection-point (DO NOT REMOVE THIS LINE)',
      '  manualService: asClass(ManualService).singleton(),\n  // nodehexagen:register-injection-point (DO NOT REMOVE THIS LINE)',
    );
    await fs.writeFile(filePath, updated, 'utf-8');

    await injectAtMarker({
      filePath,
      marker: 'nodehexagen:register-injection-point',
      resourceId: 'Order',
      content: 'orderRepository: asClass(PrismaOrderRepository).singleton(),',
    });

    const final = await fs.readFile(filePath, 'utf-8');
    expect(final).toContain('manualService: asClass(ManualService).singleton(),');
    expect(final).toContain('productRepository: asClass(PrismaProductRepository).singleton(),');
    expect(final).toContain('orderRepository: asClass(PrismaOrderRepository).singleton(),');
  });

  it('falls back gracefully when the marker line is missing, without throwing', async () => {
    await fs.writeFile(filePath, ['export function registerDependencies() {', '}', ''].join('\n'));

    const result = await injectAtMarker({
      filePath,
      marker: 'nodehexagen:register-injection-point',
      resourceId: 'Product',
      content: 'productRepository: asClass(PrismaProductRepository).singleton(),',
    });

    expect(result.injected).toBe(false);
    expect(result.reason).toMatch(/Marker .* not found/);
    const untouched = await fs.readFile(filePath, 'utf-8');
    expect(untouched).toBe('export function registerDependencies() {\n}\n');
  });

  it('returns a non-throwing failure when the target file does not exist', async () => {
    const result = await injectAtMarker({
      filePath: path.join(tmpDir, 'does-not-exist.ts'),
      marker: 'nodehexagen:register-injection-point',
      resourceId: 'Product',
      content: 'x: 1,',
    });

    expect(result.injected).toBe(false);
    expect(result.reason).toMatch(/File not found/);
  });
});
