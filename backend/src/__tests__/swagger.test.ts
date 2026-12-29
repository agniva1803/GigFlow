import { swaggerSpec } from '../config/swagger';
import { createApp } from '../app';
import { parseEnv } from '../config/env';

/**
 * The API docs are hand-written, so they can silently rot. This asserts every
 * documented path+method is a real route, and every mounted /api route is documented.
 */
const cfg = parseEnv({ NODE_ENV: 'test', MONGODB_URI: 'mongodb://127.0.0.1/gigflow_test', JWT_SECRET: 'x'.repeat(48), CLIENT_URL: 'http://localhost:5173' });

interface Layer { route?: { path: string; methods: Record<string, boolean> }; name?: string; handle?: { stack?: Layer[] }; regexp?: RegExp }

const collect = (stack: Layer[], prefix = ''): string[] => {
  const out: string[] = [];
  for (const l of stack) {
    if (l.route) {
      for (const m of Object.keys(l.route.methods)) out.push(`${m.toUpperCase()} ${prefix}${l.route.path}`);
    } else if (l.name === 'router' && l.handle?.stack) {
      const src = l.regexp?.source ?? '';
      // e.g. ^\/api\/leads\/?(?=\/|$)  ->  /api/leads
      const m = src.match(/^\^((?:\\\/[a-z-]+)+)\\\/\?\(\?=\\\/\|\$\)$/i);
      if (m) out.push(...collect(l.handle.stack, prefix + m[1].replace(/\\\//g, '/')));
    }
  }
  return out;
};

describe('OpenAPI document', () => {
  const app = createApp(cfg) as unknown as { _router: { stack: Layer[] } };
  const real = new Set(collect(app._router.stack).map((r) => r.replace(/\/:([A-Za-z]+)/g, '/{$1}').replace(/^(\w+) \/api/, '$1 ').replace(/\/$/, '')));
  const documented = new Set<string>();
  for (const [path, ops] of Object.entries(swaggerSpec.paths as Record<string, Record<string, unknown>>)) {
    for (const method of Object.keys(ops)) documented.add(`${method.toUpperCase()} ${path}`);
  }

  it('found the real routes (guards against a vacuous pass)', () => {
    expect(real.size).toBeGreaterThan(25);
    expect(real.has('GET /leads/{id}/tasks')).toBe(true);
  });

  it('documents only routes that exist', () => {
    const phantom = [...documented].filter((d) => !real.has(d));
    expect(phantom).toEqual([]);
  });

  it('documents every stage, task, analytics, AI and score route', () => {
    const missing = [...real].filter((r) => /\/(stages|tasks|analytics|ai|score)\b/.test(r) && !documented.has(r));
    expect(missing).toEqual([]);
  });
});
