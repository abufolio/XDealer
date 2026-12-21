import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/auth/refresh-token.pg.test.ts'],
    testTimeout: 60000,
    hookTimeout: 60000,
  },
});