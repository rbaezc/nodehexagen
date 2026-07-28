import type { Config } from 'jest';

const config: Config = {
  preset: 'ts-jest/presets/default-esm',
  testEnvironment: 'node',
  extensionsToTreatAsEsm: ['.ts'],
  moduleNameMapper: {
    '^(\\.{1,2}/.*)\\.js$': '$1',
    // chalk 5.x is ESM-only with Node subpath imports Jest can't load from node_modules here.
    '^chalk$': '<rootDir>/tests/__mocks__/chalk.ts',
  },
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        useESM: true,
      },
    ],
  },
  testMatch: ['**/?(*.)+(spec|test).[tj]s?(x)'],
};

export default config;
