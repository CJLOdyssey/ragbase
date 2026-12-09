import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'error',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      'no-empty': ['error', { allowEmptyCatch: true }],
      complexity: ['error', 15],
      'max-depth': ['error', 3],
    },
  },
  {
    // 图标统一从 components/icons 分类出口导入；仅 modules 内部直连 lucide。
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/components/icons/modules/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'lucide-react',
              message:
                '请从 @/components/icons/modules 导入模块图标，保持尺寸、描边和未来替换入口统一。',
            },
          ],
        },
      ],
    },
  },
  {
    // Test files: any/unused-vars relaxed (mocks & test patterns)
    files: ['src/**/__tests__/**', 'src/**/*.test.ts', 'src/**/*.test.tsx', 'src/**/*.spec.ts', 'src/**/*.spec.tsx'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': 'warn',
    },
  },
  {
    ignores: ['dist/', 'node_modules/', '*.js', 'scripts/'],
  },
  prettier,
);
