import { Router, type Express } from 'express';

/** The parts of Express's own router that this reads. They are not in its types or its docs. */
type InnerRouter = { stack: Layer[] };
type Layer = {
  route?: { path: string; methods: Record<string, boolean> };
  handle: unknown;
};

export type FoundRoute = { method: string; path: string };

function isRouter(value: unknown): value is InnerRouter {
  return typeof value === 'function' && 'stack' in value && Array.isArray(value.stack);
}

/** `/api` and `/` is `/api`. */
function join(...parts: string[]): string {
  const path = parts.join('/').replaceAll(/\/+/g, '/');
  return path.length > 1 ? path.replace(/\/$/, '') : path;
}

/**
 * For tests: every route of the app that `build` makes, with its full address.
 *
 * Express keeps the routes of each router, but not the address where a router was mounted. So while
 * the app is built, this listens to every `use` and remembers it.
 */
export function findRoutes(build: () => Express): { app: Express; routes: FoundRoute[] } {
  const mountedAt = new Map<unknown, string>();
  const prototype = (Router as unknown as { prototype: { use: (...args: unknown[]) => unknown } })
    .prototype;
  const originalUse = prototype.use;
  prototype.use = function (this: unknown, ...args: unknown[]) {
    const [first] = args;
    const path = typeof first === 'string' ? first : '/';
    for (const handler of args.flat(Infinity)) {
      if (isRouter(handler)) mountedAt.set(handler, path);
    }
    return originalUse.apply(this, args);
  };

  let app: Express;
  try {
    app = build();
  } finally {
    prototype.use = originalUse;
  }

  function routesOf(router: InnerRouter, prefix: string): FoundRoute[] {
    return router.stack.flatMap(({ route, handle }) => {
      if (route) {
        const path = join(prefix, route.path);
        return Object.keys(route.methods).map((method) => ({ method, path }));
      }
      if (!isRouter(handle)) return [];
      const path = mountedAt.get(handle);
      // Better a failing test than a route that nobody notices.
      if (path === undefined) throw new Error('a router was mounted in a way we do not know');
      return routesOf(handle, join(prefix, path));
    });
  }
  return { app, routes: routesOf(app.router as unknown as InnerRouter, '/') };
}
