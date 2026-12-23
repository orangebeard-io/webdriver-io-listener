import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    setupFiles: ['./test/setup.ts'],
    // Report to Orangebeard only where a token is configured (the pipelines)
    reporters: process.env.ORANGEBEARD_TOKEN
      ? ['default', '@orangebeard-io/vitest-orangebeard-reporter']
      : ['default'],
  },
});
