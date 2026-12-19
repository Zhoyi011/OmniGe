# 官方 AI「未明」全站知识库维护指南

「未明」是万物阁（OmniGe）的官方创作者 / 程序员角色，兼具**沉浸式陪伴对戏**与**全站活说明书**双重能力。为了避免在群聊、私聊等多处重复维护提示词导致遗漏或漂移，系统将未明的核心记忆与功能知识统一收敛到单一来源模块。

## 单一真源位置

- 核心知识模块：`client/src/data/omnigeKnowledgeBase.ts`
- 统一消费入口：
  - 群聊 AI：`client/src/services/groupAiService.ts`（通过 `isWeimingAiPersona` 与 `buildWeimingKnowledgePrompt({ channel: 'group', ... })` 自动注入）
  - 私聊 1v1 AI：`client/src/components/chat/PrivateChat.tsx` 与 `client/src/contexts/AIChatContext.tsx`（通过 `buildWeimingKnowledgePrompt({ channel: 'private', ... })` 自动注入）

## 后续新增或调整大功能时的更新步骤

1. 打开 `client/src/data/omnigeKnowledgeBase.ts`：
   - 递增 `OMNIGE_KNOWLEDGE_VERSION`（例如 `'2026.12.3'`）。
   - 在 `OMNIGE_KNOWLEDGE_SECTIONS` 中更新对应板块，或新增一条 `KnowledgeSection`：
     - `id`：唯一英文标识（例如 `'voice_room'`）。
     - `title`：简洁清晰的中文模块标题。
     - `keywords`：用户提问时高频使用的关键词数组，用于关键词相关性加权排序。
     - `priority`：基础权重（常用核心功能建议 `8~10`）。
     - `summary`：一句话概括核心能力（用于紧凑模式）。
     - `details`：2~4 条具体入口路径、数量上限、规则约束与注意事项（严禁虚构不存在的按钮或路径）。
2. 如更新涉及未明的身份基调或核心记忆，修改 `WEIMING_CORE_MEMORY`。
3. 如涉及新的测试断言，在 `client/src/data/omnigeKnowledgeBase.test.ts` 补充对应关键词匹配与文本覆盖校验，然后运行：
   ```bash
   npx --yes tsx --test client/src/data/omnigeKnowledgeBase.test.ts
   ```

## 编写原则

- **真实准确**：只写代码库中实际存在的功能入口、页面路由、数量上限与规则（例如自订拍一拍上限 50 条、原创角色不显示编号、敏感图片四态分级）。
- **克制聚焦**：每条 `details` 控制在 1~2 句话，确保在长对话上下文压缩下依然能稳定留在模型上下文窗口内。
- **情景自适应**：系统提示词已明确告知模型「仅在被咨询操作或产品相关问题时调用指南，日常闲聊与对戏时保持自然温柔的语调，不刻意背书」。
