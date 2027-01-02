import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

const base = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:dev@localhost:5433/cinema_test';

export default defineConfig({
  test: {
    include: ['tests/integration/**/*.test.ts'],
    globalSetup: './tests/integration/global-setup.ts',
    // One file runs the background worker, which would take jobs other files want to inspect.
    fileParallelism: false,
    testTimeout: 15_000,
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_URL: base,
      REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/1',
      JWT_SECRET: 'test-secret-test-secret-test-secret-test',
      WEBHOOK_SECRET: 'test-webhook-secret-test-webhook-secret',
      SMTP_URL: process.env.TEST_SMTP_URL ?? 'smtp://127.0.0.1:1025',
      MAIL_FROM: 'Test <test@example.com>',
      PUBLIC_URL: 'http://localhost:5173',
      WEBHOOK_URL: 'http://127.0.0.1:3999/api/v1/webhooks/payments',
      RATE_LIMITS: 'off',
      // Set here so that a token in .env never makes the tests call the real service.
      TMDB_TOKEN: '',
      PICTURES_DIR: join(tmpdir(), 'ticketreel-test-pictures'),
      AUTO_SCHEDULE: 'false',
    },
  },
});
