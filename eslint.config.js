import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', 'coverage/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    // Shared game logic stays pure: no DOM, no Node, no randomness or wall clock (tests and replays run it as-is).
    files: ['packages/shared/src/**/*.ts'],
    ignores: ['packages/shared/src/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['node:*', 'fs', 'path'],
              message: 'packages/shared runs in the browser too: no Node APIs.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        'window',
        'document',
        'navigator',
        'localStorage',
        'process',
        'Buffer',
      ],
      // Simulation must be deterministic (replays, seeded worlds): no randomness or wall clock.
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message: 'Pass randomness in; the simulation must be deterministic.',
        },
        { object: 'Date', property: 'now', message: 'Use world time; the simulation must be deterministic.' },
        {
          object: 'performance',
          property: 'now',
          message: 'Use world time; the simulation must be deterministic.',
        },
      ],
    },
  },
);
