import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: fileURLToPath(new URL('..', import.meta.url)),
  test: {
    include: ['tests/unit/**/*.test.ts'],
    // DOM tests opt in with a "// @vitest-environment jsdom" comment on their first line.
    environment: 'node',
    restoreMocks: true,
    testTimeout: 10_000,
  },
});
