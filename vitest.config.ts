import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Tests read shared source directly, so they never depend on a stale build.
const alias = {
  '@snaptrip/shared': fileURLToPath(new URL('./packages/shared/src/index.ts', import.meta.url)),
};

export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      { extends: true, test: { name: 'shared', include: ['packages/shared/test/**/*.spec.ts'] } },
      { extends: true, test: { name: 'web', include: ['apps/web/test/**/*.spec.ts'] } },
      { extends: true, test: { name: 'api', include: ['apps/api/test/unit/**/*.spec.ts'] } },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['apps/api/test/integration/**/*.spec.ts'],
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
