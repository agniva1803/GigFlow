import { planSeed, parseMongoUri, SeedRefusedError } from '../utils/seedGuard';

const env = (o: Record<string, string>): NodeJS.ProcessEnv => ({ NODE_ENV: 'development', ...o });
const refused = (e: NodeJS.ProcessEnv) => expect(() => planSeed(e)).toThrow(SeedRefusedError);

describe('seed safety guard', () => {
  it('refuses when NODE_ENV=production, even for a local URI', () => {
    refused(env({ NODE_ENV: 'production', MONGODB_URI: 'mongodb://localhost:27017/gigflow' }));
  });

  it('allows a local database with demo passwords', () => {
    const plan = planSeed(env({ MONGODB_URI: 'mongodb://localhost:27017/gigflow' }));
    expect(plan.isLocal).toBe(true);
    expect(plan.adminPassword).toBeTruthy();
    expect(plan.salesPassword).toBeTruthy();
  });

  it('defaults to the local dev database when MONGODB_URI is unset', () => {
    expect(planSeed(env({})).dbName).toBe('gigflow');
  });

  it('refuses a remote database without explicit confirmation', () => {
    refused(env({ MONGODB_URI: 'mongodb://db.internal.example.com:27017/gigflow' }));
  });

  it('refuses a wrong confirmation (must equal the database name)', () => {
    refused(env({ MONGODB_URI: 'mongodb://db.example.com/gigflow', CONFIRM_SEED_DATABASE: 'yes' }));
    refused(env({ MONGODB_URI: 'mongodb://db.example.com/gigflow', CONFIRM_SEED_DATABASE: 'other' }));
  });

  it('never treats an Atlas (mongodb+srv) URI as local', () => {
    refused(env({ MONGODB_URI: 'mongodb+srv://u:p@cluster0.abc.mongodb.net/gigflow' }));
  });

  it('refuses a remote database without real passwords: no demo credentials leak onto a real DB', () => {
    refused(env({ MONGODB_URI: 'mongodb://db.example.com/gigflow', CONFIRM_SEED_DATABASE: 'gigflow' }));
    refused(
      env({
        MONGODB_URI: 'mongodb://db.example.com/gigflow',
        CONFIRM_SEED_DATABASE: 'gigflow',
        SEED_ADMIN_PASSWORD: 'long-enough-admin-pw',
      })
    );
  });

  it('refuses short passwords for a remote database', () => {
    refused(
      env({
        MONGODB_URI: 'mongodb://db.example.com/gigflow',
        CONFIRM_SEED_DATABASE: 'gigflow',
        SEED_ADMIN_PASSWORD: 'short',
        SEED_SALES_PASSWORD: 'long-enough-sales-pw',
      })
    );
  });

  it('allows a confirmed remote database with strong supplied passwords', () => {
    const plan = planSeed(
      env({
        MONGODB_URI: 'mongodb://db.example.com/gigflow',
        CONFIRM_SEED_DATABASE: 'gigflow',
        SEED_ADMIN_PASSWORD: 'long-enough-admin-pw',
        SEED_SALES_PASSWORD: 'long-enough-sales-pw',
      })
    );
    expect(plan.isLocal).toBe(false);
    expect(plan.adminPassword).toBe('long-enough-admin-pw');
  });

  it('refuses a URI with no database name', () => {
    refused(env({ MONGODB_URI: 'mongodb://localhost:27017' }));
    refused(env({ MONGODB_URI: 'mongodb://localhost:27017/' }));
  });

  it('refuses garbage', () => {
    refused(env({ MONGODB_URI: 'http://localhost/gigflow' }));
  });

  it('a multi-host replica set is local only if every host is local', () => {
    refused(env({ MONGODB_URI: 'mongodb://localhost:27017,db.example.com:27017/gigflow' }));
  });

  describe('parseMongoUri', () => {
    it('handles credentials, ports, options and multiple hosts', () => {
      expect(parseMongoUri('mongodb://user:p%40ss@a.example.com:27017,b.example.com:27018/mydb?retryWrites=true')).toEqual({
        hosts: ['a.example.com', 'b.example.com'],
        dbName: 'mydb',
      });
    });
  });
});
