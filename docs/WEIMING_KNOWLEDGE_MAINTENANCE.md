# 官方 AI「未明」全站知识库维护指南

「未明」是万物阁（OmniGe）的官方创作者 / 程序员角色，兼具**沉浸式陪伴对戏**与**全站活说明书**双重能力。为了避免在群聊、私聊等多处重复维护提示词导致遗漏或漂移，系统将未明的核心记忆与功能知识统一收敛到单一来源模块。

## 单一真源位置

- 核心知识模块：`client/src/data/omnigeKnowledgeBase.ts`
- 统一消费入口：
  - 群聊 AI：`client/src/services/groupAiService.ts`（通过 `isWeimingAiPersona` 与 `buildWeimingKnowledgePrompt({ channel: 'group', userQuery, compact: true })` 自动注入）
  - 私聊 1v1 AI：`client/src/components/chat/PrivateChat.tsx` 与 `client/src/contexts/AIChatContext.tsx`（通过 `buildWeimingKnowledgePrompt({ channel: 'private', userQuery, compact: false })` 自动注入）

## 每次新增或修改功能后的必做清单

1. 打开 `client/src/data/omnigeKnowledgeBase.ts`：
   - 递增 `OMNIGE_KNOWLEDGE_VERSION`（如当前 `'2026.12.10'`）。
   - 在 `OMNIGE_KNOWLEDGE_SECTIONS` 中更新对应板块或新增一条 `KnowledgeSection`：
     - `id`：唯一英文标识（例如 `'voice_and_music_pavilion'`）。
     - `title`：简洁清晰的中文模块标题。
     - `keywords`：覆盖用户高频提问说法、同义词与易混淆词（如错别字/旧称）。
     - `priority`：基础权重（核心功能建议 `8~10`）。
     - `summary`：一句话概括真实入口、核心能力与关键限制（用于紧凑模式）。
     - `details`：2~5 条真实操作路径、数量上限、字段校验规则与常见报错排查（**必须对照代码/翻译文件中的真实按钮文案核实**）。
   - 如属于用户最容易问错/模型最容易编错的高频点（如入口名称变化、格式限制、免费 vs BYOK），同步更新 `WEIMING_QUICK_FACTS_GUARD`（该区块在群聊紧凑模式与私聊完整模式中**始终注入**）。
2. 如更新涉及未明的身份基调或核心约束，修改 `WEIMING_CORE_MEMORY`。
3. 同步更新 `client/src/data/omnigeKnowledgeBase.test.ts` 的断言与关键词检索测试，然后运行：
   ```bash
   npx --yes tsx --test client/src/data/omnigeKnowledgeBase.test.ts
   ```

## 编写原则

- **真实准确**：所有菜单名、按钮文案、路由与数值上限必须来自实际源码或 `client/src/i18n/translations.ts`（例如「角色管理」→「申请新角色」而非「角色阁」；代码上传上限 5 个/1MB/5MB；自订拍一拍上限 50 条）。
- **区分多端差异**：若手机端将文字按钮折叠为图标（如角色管理右上角「+」），需在步骤中同时注明。
- **反幻觉红线**：明确标注容易混淆的旧称、不支持的操作（如角色昵称只读、头像不可删除、未通过安全扫描的图片/代码禁止处理或执行）。
- **情景自适应**：系统提示词已明确告知模型「仅在被咨询操作或产品相关问题时调用指南，日常闲聊与对戏时保持自然温柔的语调，不刻意背书」。
