// chalk 5.x is ESM-only and uses Node subpath imports (`#ansi-styles`) that this project's Jest
// setup (ts-jest in useESM mode, but not running under Jest's experimental native-ESM runtime)
// cannot load from node_modules. Any test that transitively imports a module using chalk (e.g.
// src/commands/generate.ts) needs this stand-in instead of the real package.
const identity = (s: string) => s;

const chalk = new Proxy(identity, {
  get: () => chalk,
  apply: (_target, _thisArg, args: [string]) => args[0],
});

export default chalk;
