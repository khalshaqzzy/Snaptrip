import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const mockImports = {
  group: ['**/data/mock/**', '**/mock/*', './mock/*'],
  message: 'Mock code and fixtures load only through provider.ts.',
};

export default tseslint.config(
  { ignores: ['**/dist/**', '**/coverage/**'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-dynamic-delete': 'off',
      '@typescript-eslint/no-extraneous-class': 'off',
      '@typescript-eslint/no-invalid-void-type': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { varsIgnorePattern: '^_', argsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['**/*.mjs', '**/*.js'],
    languageOptions: {
      globals: Object.fromEntries(
        [
          'process',
          'console',
          'fetch',
          'URL',
          'performance',
          'setTimeout',
          'AbortSignal',
          'Buffer',
        ].map((g) => [g, 'readonly']),
      ),
    },
  },
  {
    // They read what two versions of the app answer, which have no types in common.
    files: ['evals/**/*.ts'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    ignores: ['apps/web/src/lib/data/**'],
    rules: {
      'no-restricted-globals': ['error', { name: 'fetch', message: 'Use SnaptripDataProvider.' }],
    },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    ignores: ['apps/web/src/lib/data/mock/**'],
    rules: { 'no-restricted-imports': ['error', { patterns: [mockImports] }] },
  },
);
