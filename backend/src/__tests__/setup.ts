import mongoose from 'mongoose';
// Importing this applies the same global mongoose options as production (notably sanitizeFilter: true).
// Without it, server-built operator filters ($in/$ne/$lt) pass in tests but fail on the real server.
import '../config/database';

// Tests run against a real MongoDB-compatible server, not a mocked ODM, so
// indexes, casts, aggregation and query semantics are genuine.
//  - CI / normal dev: mongodb-memory-server downloads a real mongod (7.0.x).
//  - Restricted networks: set TEST_MONGODB_URI to any reachable server. The
//    database name MUST contain "test": every collection is emptied after
//    each test, so we refuse to run against anything else.
let memoryServer: { getUri(): string; stop(): Promise<boolean> } | undefined;

beforeAll(async () => {
  const external = process.env.TEST_MONGODB_URI;
  let uri: string;

  if (external) {
    if (!/test/i.test(new URL(external).pathname)) {
      throw new Error('TEST_MONGODB_URI must point at a database whose name contains "test"');
    }
    uri = external;
  } else {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    memoryServer = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
    uri = memoryServer.getUri();
  }

  await mongoose.connect(uri);
});

afterEach(async () => {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key].deleteMany({});
  }
});

afterAll(async () => {
  await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
});
