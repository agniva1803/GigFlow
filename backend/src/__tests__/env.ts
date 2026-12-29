// Runs before every test file (jest `setupFiles`), before any module is imported.
// Satisfies the strict config validation with test-only values.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-jwt-secret-0123456789abcdef0123456789';
process.env.JWT_EXPIRES_IN = '1h';
process.env.CLIENT_URL = 'http://localhost:5173';
// Generous limits so functional tests are not throttled; limiter behaviour
// itself is tested with its own app instance.
process.env.RATE_LIMIT_AUTH_MAX = '10000';
process.env.RATE_LIMIT_API_MAX = '100000';
process.env.RATE_LIMIT_BULK_MAX = '10000';
