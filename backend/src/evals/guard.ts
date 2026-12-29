/**
 * Evals create and delete users, leads and tasks. They must never be pointed at
 * a real database, so the target is an explicit opt-in and is checked here
 * before anything connects:
 *  - it is read from EVAL_MONGODB_URI only (never MONGODB_URI);
 *  - it must be a local/self-hosted URI, not an Atlas (mongodb+srv / *.mongodb.net) one;
 *  - the database name must contain "eval" or "test" as a whole word (split on _ or -);
 *  - it must differ from the app's own MONGODB_URI database.
 */
export class EvalGuardError extends Error {}

const dbNameOf = (uri: string): string => {
  const m = uri.match(/^mongodb:\/\/[^/]+\/([^?]*)/i);
  return m ? decodeURIComponent(m[1]) : '';
};

export interface GuardOptions {
  /** Name of the environment variable that held the URI, for error messages. */
  envName?: string;
  /** One of these must appear as a whole word (split on _ or -) in the database name. */
  words?: string[];
}

export const assertSafeEvalDatabase = (uri: string | undefined, appUri: string | undefined = undefined, opts: GuardOptions = {}): string => {
  const envName = opts.envName ?? 'EVAL_MONGODB_URI';
  const allowed = opts.words ?? ['eval', 'test'];
  if (!uri) throw new EvalGuardError(`Set ${envName} to a throwaway database (for example mongodb://127.0.0.1:27017/gigflow_${allowed[0]}). It never falls back to MONGODB_URI.`);
  if (/^mongodb\+srv:/i.test(uri) || /mongodb\.net/i.test(uri)) throw new EvalGuardError('Refusing to use Atlas / a remote cluster for evals or E2E tests. Use a local throwaway database.');
  if (!/^mongodb:\/\//i.test(uri)) throw new EvalGuardError(`${envName} must be a mongodb:// URI.`);
  const name = dbNameOf(uri);
  if (!name) throw new EvalGuardError(`${envName} must name a database.`);
  const words = name.toLowerCase().split(/[_-]/);
  if (!allowed.some((w) => words.includes(w))) throw new EvalGuardError(`Database "${name}" does not look like a throwaway database: its name must contain ${allowed.map((w) => `"${w}"`).join(' or ')} (for example gigflow_${allowed[0]}).`);
  if (appUri && dbNameOf(appUri) === name && appUri.replace(/\/[^/]*$/, '') === uri.replace(/\/[^/]*$/, '')) {
    throw new EvalGuardError(`${envName} points at the same database as MONGODB_URI.`);
  }
  return name;
};
