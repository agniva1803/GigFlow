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

export const assertSafeEvalDatabase = (uri: string | undefined, appUri: string | undefined = undefined): string => {
  if (!uri) throw new EvalGuardError('Set EVAL_MONGODB_URI to a throwaway database (for example mongodb://127.0.0.1:27017/gigflow_eval). Evals never fall back to MONGODB_URI.');
  if (/^mongodb\+srv:/i.test(uri) || /mongodb\.net/i.test(uri)) throw new EvalGuardError('Refusing to run evals against Atlas / a remote cluster. Use a local throwaway database.');
  if (!/^mongodb:\/\//i.test(uri)) throw new EvalGuardError('EVAL_MONGODB_URI must be a mongodb:// URI.');
  const name = dbNameOf(uri);
  if (!name) throw new EvalGuardError('EVAL_MONGODB_URI must name a database.');
  const words = name.toLowerCase().split(/[_-]/);
  if (!words.includes('eval') && !words.includes('test')) throw new EvalGuardError(`Database "${name}" does not look like a throwaway database: its name must contain "eval" or "test" (for example gigflow_eval).`);
  if (appUri && dbNameOf(appUri) === name && appUri.replace(/\/[^/]*$/, '') === uri.replace(/\/[^/]*$/, '')) {
    throw new EvalGuardError('EVAL_MONGODB_URI points at the same database as MONGODB_URI.');
  }
  return name;
};
