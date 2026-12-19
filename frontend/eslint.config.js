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
      // 「打开弹窗时在 effect 内同步重置表单状态」是 react-hooks v7 新增规则，
      // 既有弹窗组件按旧模式编写，先降级为 warn 作为后续重构（key 重挂载/派生状态）提示。
      'react-hooks/set-state-in-effect': 'warn',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'error',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      'no-empty': ['error', { allowEmptyCatch: true }],
      // 知识库/模型中心历史组件函数分支较多，拆除前先作为 warn 提示（仍保留 15 的提示阈值），
      // 新增代码请尽量拆分函数避免继续推高复杂度。
      complexity: ['warn', 15],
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
    // AntD 只能从统一入口进：基础控件（Input/Select/Checkbox/Tag/Modal/Button）
    // 一律走 components/common 或 shared 壳层，避免同一控件出现第二套用法。
    // 复杂控件（Table/DatePicker/Tabs/Dropdown/Tooltip/Avatar/InputNumber/ConfigProvider）
    // 没有项目等价物，允许业务侧直接用。
    files: ['src/**/*.{ts,tsx}'],
    ignores: [
      'src/components/common/**',
      'src/components/shared/MobileModal.tsx',
      'src/components/shared/list/**',
      'src/App.tsx',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'antd',
              importNames: ['Input', 'Select', 'Checkbox', 'Tag', 'Modal', 'Button'],
              message:
                '基础控件请走统一入口：Input → @/components/common/app_input、Select → app_select、Tag → app_tag、Checkbox → @/ui/checkbox、Modal → shared/MobileModal、Button → @/ui/button。',
            },
          ],
        },
      ],
    },
  },
  {
    // 路由声明必须集中在 src/App.tsx（routing.md §1），防止虚拟分发复发：
    // 页面/布局组件内声明 <Route> 或调用 createBrowserRouter 会让 URL→组件
    // 映射再次分裂。App.tsx 本身与测试文件（RequireAuth.test.tsx 等真实声明
    // <Route> 验证路由行为）豁免。
    files: ['src/**/*.{ts,tsx}'],
    ignores: [
      'src/App.tsx',
      'src/**/__tests__/**',
      'src/**/*.test.{ts,tsx}',
      'src/**/*.spec.{ts,tsx}',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'JSXElement[name.name="Route"]',
          message: '路由声明必须集中在 src/App.tsx（routing.md §1），禁止在页面/布局组件内声明 <Route>',
        },
        {
          selector: 'CallExpression[callee.name="createBrowserRouter"]',
          message: '路由树只能由 src/App.tsx 创建（routing.md §1）',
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
