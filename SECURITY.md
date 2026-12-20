# SECURITY · RagBase

安全红线全文见根 `CLAUDE.md` §安全红线;本文是报告与设防速查。

## 认证与会话

- JWT 认证,HttpOnly Cookie 承载;RBAC 三角色(member / auditor / admin),auditor 可由 admin 在界面授予
- 密码策略:bcrypt 哈希 + 复杂度校验;「最后一名启用管理员」保护防止自锁
- 会话失效:停用/删除用户、角色降级 MUST 即时吊销其 Token

## SSRF 防护

- URL 导入 MUST 逐跳校验:每次重定向重新解析 IP;禁止私有网段(10/8、172.16/12、192.168/16、127/8、169.254/16、::1、fc00::/7)及回环
- NEVER 跳过校验以「用户自担风险」放行——导入与探测同规则

## API Key 治理

- API Key MUST Vault 加密存储;展示一律掩码 ····尾号;NEVER 完整 Key 落日志/响应/页面
- 密钥删除不可逆;删除前 MUST 按关联模型数给出影响确认
- 审计:密钥增删改/启停 MUST 写审计日志并注明动作主体

## 速率限制

- 登录、注册、检索、导入按用户 + IP 双维度限流;失败次数触发临时锁定
- 检索链路(embed/rerank/LLM)按 Key 配额兜底:Key 禁用即时切断调用

## 审计可追溯

- 治理动作(密钥、知识条目、权限、审计记录修改)MUST 记录:谁、何时、改了什么
- 审计记录 NEVER 允许静默改写历史——纠错以新记录追加

## 报告安全问题

- 首选渠道:邮件报告至 `security@example.com`(占位邮箱;发布前 MUST 替换为实际地址)
- 报告 MUST 附复现步骤 + 影响面;敏感细节(密钥、PII)NEVER 贴公开 Issue
- 仓库开启 GitHub Private Vulnerability Report 后,可先替换为 PVR 通道
