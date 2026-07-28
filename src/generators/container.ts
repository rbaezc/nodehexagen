import { ProjectChoices } from './types.js';

export const IMPORT_MARKER = 'nodehexagen:import-injection-point';
export const CRADLE_MARKER = 'nodehexagen:cradle-injection-point';
export const REGISTER_MARKER = 'nodehexagen:register-injection-point';

function unitOfWorkClassName(orm: ProjectChoices['orm']): string | null {
  if (orm === 'Prisma') return 'PrismaUnitOfWork';
  if (orm === 'Drizzle') return 'DrizzleUnitOfWork';
  if (orm === 'Mongoose') return 'MongooseUnitOfWork';
  return null;
}

/** Mirrors buildUserRepository's classPrefix mapping in userAuth.ts (not imported directly, to
 * avoid this purely-string-building module depending on the file-writing one). */
function userRepoClassName(orm: ProjectChoices['orm']): string {
  if (orm === 'Prisma') return 'Prisma';
  if (orm === 'Drizzle') return 'Drizzle';
  if (orm === 'Mongoose') return 'Mongoose';
  return 'InMemory';
}

export function buildContainer(choices: ProjectChoices): string {
  const { orm, auth } = choices;
  const uowClass = unitOfWorkClassName(orm);

  const staticImports: string[] = [
    `import { IIdempotencyStore } from '../../domain/ports/IIdempotencyStore.js';`,
    `import { InMemoryIdempotencyStore } from '../database/InMemoryIdempotencyStore.js';`,
  ];
  const staticCradle: string[] = [`  idempotencyStore: IIdempotencyStore;`];
  const staticRegister: string[] = [
    `  container.register({\n    idempotencyStore: asClass(InMemoryIdempotencyStore).singleton(),\n  });`,
  ];

  if (uowClass) {
    staticImports.push(`import { IUnitOfWork } from '../../domain/ports/IUnitOfWork.js';`);
    staticImports.push(`import { ${uowClass} } from '../database/${uowClass}.js';`);
    staticCradle.push(`  unitOfWork: IUnitOfWork;`);
    staticRegister.push(`  container.register({\n    unitOfWork: asClass(${uowClass}).singleton(),\n  });`);
  }

  if (auth === 'JWT') {
    const userRepoClass = userRepoClassName(orm);
    staticImports.push(`import { IAuthPort } from '../../domain/ports/IAuthPort.js';`);
    staticImports.push(`import { JwtAuthAdapter } from '../security/JwtAuthAdapter.js';`);
    staticImports.push(`import { IUserRepository } from '../../domain/repositories/IUserRepository.js';`);
    staticImports.push(`import { ${userRepoClass}UserRepository } from '../database/${userRepoClass}UserRepository.js';`);
    staticImports.push(`import { RegisterUseCase, LoginUseCase } from '../../application/usecases/auth/AuthUseCases.js';`);
    staticImports.push(`import { AuthController } from '../http/controllers/AuthController.js';`);
    staticCradle.push(`  authService: IAuthPort;`);
    staticCradle.push(`  userRepository: IUserRepository;`);
    staticCradle.push(`  registerUseCase: RegisterUseCase;`);
    staticCradle.push(`  loginUseCase: LoginUseCase;`);
    staticCradle.push(`  authController: AuthController;`);
    staticRegister.push(
      `  container.register({\n    authService: asClass(JwtAuthAdapter).singleton(),\n    userRepository: asClass(${userRepoClass}UserRepository).singleton(),\n    registerUseCase: asClass(RegisterUseCase).singleton(),\n    loginUseCase: asClass(LoginUseCase).singleton(),\n    authController: asClass(AuthController).singleton(),\n  });`,
    );
  }

  const importsBlock = staticImports.length > 0 ? `${staticImports.join('\n')}\n` : '';
  const cradleBlock = staticCradle.length > 0 ? `${staticCradle.join('\n')}\n` : '';
  const registerBlock = staticRegister.length > 0 ? `${staticRegister.join('\n\n')}\n\n` : '';

  return `import { createContainer, InjectionMode, asClass } from 'awilix';
${importsBlock}// ${IMPORT_MARKER} (DO NOT REMOVE THIS LINE)

// Interface that describes the container's registered dependencies
export interface ICradle {
${cradleBlock}  // ${CRADLE_MARKER} (DO NOT REMOVE THIS LINE)
}

export const container = createContainer<ICradle>({
  injectionMode: InjectionMode.CLASSIC,
});

export function registerDependencies() {
${registerBlock}  // ${REGISTER_MARKER} (DO NOT REMOVE THIS LINE)
}
`;
}
