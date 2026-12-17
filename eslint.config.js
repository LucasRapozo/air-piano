import js from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default [
  { ignores: ['dist', 'coverage'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
  },
  {
    files: ['*.config.{ts,js}', 'tests/**/*.ts'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.node,
    },
  },
  reactHooks.configs.flat.recommended,
  reactRefresh.configs.vite,
  {
    files: ['src/core/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react',
              message: 'Modules in src/core/ must not depend on React.',
            },
            {
              name: 'react-dom',
              message: 'Modules in src/core/ must not depend on React DOM.',
            },
            {
              name: 'react-dom/client',
              message: 'Modules in src/core/ must not depend on React DOM.',
            },
          ],
          patterns: [
            {
              group: ['@/ui', '@/ui/*', '../ui/*', '../../ui/*', '**/ui/**'],
              message: 'Modules in src/core/ must remain isolated from src/ui/.',
            },
          ],
        },
      ],
    },
  },
  eslintConfigPrettier,
];
