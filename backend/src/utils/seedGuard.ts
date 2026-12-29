/**
 * Safety checks for the destructive demo-seed CLI (`npm run seed`).
 *
 * The seed WIPES users, leads and activity. Previously it was also reachable
 * over HTTP and shipped hard-coded demo credentials. It is now CLI-only and
 * refuses anything that could be a real database unless the operator
 * explicitly types the database name to confirm.
 */
export interface SeedPlan {
  dbName: string;
  isLocal: boolean;
  adminPassword: string;
  salesPassword: string;
}

export class SeedRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SeedRefusedError';
  }
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const DEMO_ADMIN_PASSWORD = 'admin12345';
const DEMO_SALES_PASSWORD = 'sales12345';
const MIN_REMOTE_PASSWORD = 12;

/** Extracts hosts and database name from a mongodb:// or mongodb+srv:// URI. */
export const parseMongoUri = (uri: string): { hosts: string[]; dbName: string } => {
  const m = /^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)(?:\/([^?]*))?/.exec(uri.trim());
  if (!m) throw new SeedRefusedError('MONGODB_URI is not a valid MongoDB connection string');
  const hosts = m[1].split(',').map((h) => h.replace(/:\d+$/, '').toLowerCase());
  return { hosts, dbName: decodeURIComponent(m[2] ?? '') };
};

export const planSeed = (env: NodeJS.ProcessEnv = process.env): SeedPlan => {
  if (env.NODE_ENV === 'production') {
    throw new SeedRefusedError('Refusing to seed: NODE_ENV=production. The seed script wipes all data.');
  }

  const uri = env.MONGODB_URI?.trim() || 'mongodb://localhost:27017/gigflow';
  const { hosts, dbName } = parseMongoUri(uri);
  if (!dbName) throw new SeedRefusedError('Refusing to seed: MONGODB_URI must name a database (…/gigflow)');

  // mongodb+srv:// (Atlas and other hosted clusters) is never treated as local.
  const isLocal = !uri.startsWith('mongodb+srv://') && hosts.every((h) => LOCAL_HOSTS.has(h));

  if (!isLocal && env.CONFIRM_SEED_DATABASE !== dbName) {
    throw new SeedRefusedError(
      `Refusing to wipe remote database "${dbName}" on ${hosts.join(',')}. ` +
        `If that is really intended, re-run with CONFIRM_SEED_DATABASE=${dbName}`
    );
  }

  const adminPassword = env.SEED_ADMIN_PASSWORD || (isLocal ? DEMO_ADMIN_PASSWORD : '');
  const salesPassword = env.SEED_SALES_PASSWORD || (isLocal ? DEMO_SALES_PASSWORD : '');

  if (!isLocal) {
    for (const [name, value] of [
      ['SEED_ADMIN_PASSWORD', adminPassword],
      ['SEED_SALES_PASSWORD', salesPassword],
    ] as const) {
      if (value.length < MIN_REMOTE_PASSWORD) {
        throw new SeedRefusedError(
          `${name} must be set to at least ${MIN_REMOTE_PASSWORD} characters when seeding a non-local database (no default demo password is used)`
        );
      }
    }
  }

  return { dbName, isLocal, adminPassword, salesPassword };
};
