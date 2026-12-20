# CONTRIBUTING · RagBase

单人项目:本文件同时是自检清单。所有规则 MUST 可判定,细则见 `.claude/rules/`。

## 分支命名

- MUST 使用 Conventional Commits 对应前缀:`feat/`、`fix/`、`docs/`、`style/`、`refactor/`、`test/`、`chore/`
- NEVER 在 main 上直接开发——MUST 从 `feat/<topic>` 分支提交

## 提交格式

```
<type>(<scope>): <中文描述>
```

示例:

```
feat(model-center): API 密钥页新增供应商筛选
fix(keys): 密钥编辑审计补全改名与启停
```

- scope MUST 用英文短横线(与 git log 现状一致);描述用中文
- NEVER 提交含硬编码密钥/Token 的文件——pre-commit/pre-push 检查一律按泄露处理

## PR 自检

- [ ] 后端 `make test-backend` 通过;前端 `npx vitest run` 通过
- [ ] `make lint-backend` / `npx eslint src/` 通过,typecheck 零错误
- [ ] 无硬编码密钥:grep 源码无明文 API Key/Token
- [ ] 涉及 UI 的改动已对照 `.claude/rules/ui.md` 与 `.claude/rules/style-system.md` 规范（共享布局类复用、无新增全局 CSS）
