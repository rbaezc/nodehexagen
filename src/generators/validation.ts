import { Framework, ParsedField, Validation } from './types.js';

export type MapTarget = 'prisma' | 'drizzleColumn' | 'mongoose' | 'zod' | 'ts';

/** Single source of truth for field-type mapping, used by every codegen target (previously duplicated/inconsistent per-ORM ternaries). */
export function mapFieldType(type: string, target: MapTarget): string {
  switch (target) {
    case 'prisma':
      if (type === 'number') return 'Float';
      if (type === 'boolean') return 'Boolean';
      return 'String';
    case 'drizzleColumn':
      if (type === 'number') return 'integer';
      if (type === 'boolean') return 'boolean';
      return 'text';
    case 'mongoose':
      if (type === 'number') return 'Number';
      if (type === 'boolean') return 'Boolean';
      return 'String';
    case 'zod':
      if (type === 'number') return 'z.number()';
      if (type === 'boolean') return 'z.boolean()';
      if (type === 'string') return 'z.string()';
      return `z.string() /* TODO: unmapped field type "${type}" */`;
    case 'ts':
    default:
      return type;
  }
}

export function decoratorFor(type: string): string {
  if (type === 'number') return '@IsNumber()';
  if (type === 'boolean') return '@IsBoolean()';
  if (type === 'string') return '@IsString()';
  return `@IsString() // TODO: unmapped field type "${type}"`;
}

export function sampleValueFor(type: string): string {
  if (type === 'number') return '1';
  if (type === 'boolean') return 'true';
  return "'test'";
}

export function buildDto(className: string, fields: ParsedField[], validation: Validation): string {
  if (validation === 'Zod') {
    return `import { z } from 'zod';

export const create${className}Schema = z.object({
${fields.map((f) => `  ${f.name}: ${mapFieldType(f.type, 'zod')},`).join('\n')}
});

export type Create${className}Dto = z.infer<typeof create${className}Schema>;
`;
  }

  if (validation === 'ClassValidator') {
    const usedDecorators = new Set(fields.map((f) => decoratorFor(f.type).split('(')[0].replace('@', '').split(' ')[0]));
    return `import { ${Array.from(usedDecorators).sort().join(', ')} } from 'class-validator';

export class Create${className}Dto {
${fields.map((f) => `  ${decoratorFor(f.type)}\n  ${f.name}!: ${f.type};`).join('\n\n')}
}
`;
  }

  return `export interface Create${className}Dto {
${fields.map((f) => `  ${f.name}: ${f.type};`).join('\n')}
}
`;
}

export interface ControllerMethodImport {
  what: string;
  from: string;
}

export function dtoImportPath(camelName: string, className: string): string {
  return `../../../application/dtos/Create${className}Dto.js`;
}

export function buildCreateMethodBody(framework: Framework, validation: Validation, className: string): string {
  const parseBlock =
    validation === 'Zod'
      ? {
          Fastify: `    const parsed = create${className}Schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: parsed.error.flatten() });
    }
    const result = await this.create${className}UseCase.execute(parsed.data);
    return reply.status(201).send(result);`,
          Express: `    const parsed = create${className}Schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.flatten() });
    }
    const result = await this.create${className}UseCase.execute(parsed.data);
    res.status(201).json(result);`,
          Koa: `    const parsed = create${className}Schema.safeParse(ctx.request.body);
    if (!parsed.success) {
      ctx.status = 400;
      ctx.body = { error: parsed.error.flatten() };
      return;
    }
    const result = await this.create${className}UseCase.execute(parsed.data);
    ctx.status = 201;
    ctx.body = result;`,
        }[framework]
      : validation === 'ClassValidator'
        ? {
            Fastify: `    const dto = plainToInstance(Create${className}Dto, request.body);
    const errors = await validate(dto);
    if (errors.length > 0) {
      return reply.status(400).send({ errors });
    }
    const result = await this.create${className}UseCase.execute(dto);
    return reply.status(201).send(result);`,
            Express: `    const dto = plainToInstance(Create${className}Dto, req.body);
    const errors = await validate(dto);
    if (errors.length > 0) {
      return res.status(400).json({ errors });
    }
    const result = await this.create${className}UseCase.execute(dto);
    res.status(201).json(result);`,
            Koa: `    const dto = plainToInstance(Create${className}Dto, ctx.request.body);
    const errors = await validate(dto);
    if (errors.length > 0) {
      ctx.status = 400;
      ctx.body = { errors };
      return;
    }
    const result = await this.create${className}UseCase.execute(dto);
    ctx.status = 201;
    ctx.body = result;`,
          }[framework]
        : {
            Fastify: `    const data = request.body as Create${className}Dto;
    const result = await this.create${className}UseCase.execute(data);
    return reply.status(201).send(result);`,
            Express: `    const data = req.body as Create${className}Dto;
    const result = await this.create${className}UseCase.execute(data);
    res.status(201).json(result);`,
            Koa: `    const data = ctx.request.body as Create${className}Dto;
    const result = await this.create${className}UseCase.execute(data);
    ctx.status = 201;
    ctx.body = result;`,
          }[framework];

  return parseBlock;
}
