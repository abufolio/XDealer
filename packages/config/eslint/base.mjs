import path from 'node:path';
import { fileURLToPath } from 'node:url';

import tseslint from 'typescript-eslint';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/**
 * Shared ESLint flat config. Framework-independent: it must not import any
 * application package.
 */
export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.next/**',
      '**/coverage/**',
      'apps/api/src/generated/prisma/**',
    ],
  },
  ...tseslint.configs.recommended,
  {
    // Use the workspace tsconfig so rules that inspect compiler options (for
    // example consistent-type-imports with emitDecoratorMetadata) see them.
    files: ['**/*.ts', '**/*.tsx', '**/*.mts'],
    languageOptions: {
      parserOptions: {
        projectService: {
          // Config files and tooling fixtures that are not part of a package
          // tsconfig still need a parser project for type-aware rules.
          allowDefaultProject: [
            '.agents/skills/hallmark/scripts/fixtures/tailwind-fail/Hero.tsx',
            '.agents/skills/hallmark/scripts/fixtures/tailwind-pass/Hero.tsx',
            'apps/api/prisma.config.ts',
            'apps/api/vitest.config.ts',
            'apps/api/vitest.integration.config.ts',
          ],
        },
        tsconfigRootDir: repoRoot,
      },
    },
  },
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.mts'],
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
);
