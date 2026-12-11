# 万物阁全端体验重构与核心功能实装规划

本规划旨在将万物阁（OmniGe）升级为全面适配手机、平板与桌面端的弹性响应式角色扮演社交平台：打通跨端新手引导与漫游导览、实装可自定义 AI 对戏与群聊 `@AI` 共演、重做全功能图片裁剪编辑器、基于 Supabase 重构好友系统与万物阁统一二维码扫描器，并彻底移除活动中心（小游戏）模块。

---

### User Review & Critical Decisions

> [!IMPORTANT]
> 以下核心产品与交互决策已基于您的确认锁定，并在本架构方案中全量落地：

- **Confirmed Decision 1（全端统一引导链路）**：将手机、平板与桌面端合并为一套响应式 Onboarding 向导，首次登录未完成引导时自动弹出（并支持在设置页重置重播），完成后自动串联响应式的 `react-joyride` 导览，按屏幕尺寸动态调整提示卡位置与步序。
- **Confirmed Decision 2（自定义 AI 对戏 & 群聊 `@AI` 共演）**：支持用户自由创建/编辑自定义 AI 角色并永久保留独立聊天记录；同时允许群主/创建者将 AI 角色拉入聊群，在群内通过 `@AI角色` 召唤回复——AI 会读取最近群消息，并精准区分“角色发言（IC）”与“本人场外发言（OOC）”来决定回复语气与方式。
- **Confirmed Decision 3（全功能图片裁剪与贴纸编辑器）**：重做图片裁剪工具，集成预设比例（1:1 头像、1:1 表情包、3:4 立绘、16:9 封面、自由比例）、精细旋转与翻转、滤镜调色、文字贴纸，并同时支持 `Blob` 与 `Base64` 导出及后续原生 App（Capacitor）兼容。
- **Confirmed Decision 4（万物阁统一二维码扫描器 & 删除小游戏）**：废弃系统原带扫码样式，重做万物阁统一海盐毛玻璃扫描界面（支持实时摄像头扫码、相册选图解码与口令/链接兜底）；同时彻底下线并删除所有活动中心与小游戏模块。

---

### 1. Overview & Core Concept

- **What It Does**：
  - 提供从“注册登录 -> 跨端 Onboarding 建角 -> 交互式功能导览 -> 群聊 / AI 对戏 / 好友私聊”的完整无缝闭环。
  - 将群聊升级为人与 AI 角色同台共演的沉浸式语 C 空间：支持区分“角色扮演发言”与“玩家本人发言”，并可随时 `@` 群内 AI 角色接戏互动。
  - 配备全能图片裁剪工作台与万物阁定制扫码器，覆盖头像更换、自定义表情包制作、群头像裁剪、扫码加好友/进群等高频社交场景。
- **Target Audience / Persona**：在手机、平板或桌面端进行二次元/原创角色扮演（OC/语 C）、创作互动故事及轻量社交的玩家与创作者。
- **Key Value**：消除三端布局错位与引导割裂，让自定义 AI 真正融入多人群聊生态，并确保所有社交、好友与媒体编辑链路均直连 Supabase 云端与 Cloudinary 存储，无任何假数据或残余小游戏干扰。

---

### 2. User Experience & Visual Design

- **Key User Flows**：
  1. **全端引导闭环**：登录后若档案未完成 Onboarding → 弹出统一响应式引导卡（完善昵称/生日 → 选择或创建初始角色 → 填写邀请码或跳过）→ 同步云端状态并平滑进入聊天大厅 → 自动拉起匹配当前设备视口的 `react-joyride` 大厅引导；首次点击进入群聊时触发第二阶段群内引导。
  2. **自定义 AI 对戏与群内 `@AI` 共演**：
     - 在“AI 对戏”频道中可新建、编辑或切换多个自定义 AI 角色（人设、性格、语气、回复长度、头像），每段对话均持久化云端历史，支持剧情续写、重新生成、插入动作与清空开新章。
     - 群聊创建者可在群管理/成员面板中“添加 AI 角色入群”；群内输入框支持切换当前发言模式（`角色发言` / `本人发言`）并输入 `@` 唤出人类成员与 AI 角色混合选单；发送含 `@AI角色` 的消息后，系统自动汇总近期群聊上下文并标注每条消息的发言身份，驱动 AI 以贴合当下语境（入戏回应或友好接话）的方式将回复写入群聊时间线。
  3. **全能图片裁剪编辑器**：选择本地图片或拍摄照片 → 选择场景预设（头像圆形预览 / 表情包透明 PNG / 封面 / 自由框）→ 缩放、精细旋转（-45°~+45° + 90°快转）、镜像翻转 → 应用滤镜预设与文字贴纸 → 输出高清 `Blob` 直传 Cloudinary（或回传 `Base64` 预览）。
  4. **万物阁统一扫码器**：点击顶栏/侧栏扫码按钮 → 打开海盐毛玻璃取景框 → 支持实时摄像头扫描（含前后摄切换、闪光灯开关与对焦框）、相册图片二维码解析及手动粘贴万物阁分享口令/链接 → 自动识别进群、加角色好友、查看动态或安全外链跳转。
  5. **纯净化导航**：移除所有活动中心与小游戏入口，使移动端底部/抽屉菜单、平板侧栏与桌面左栏的导航结构对称精简。

- **Visual Identity & Theme**：
  - *Aesthetic Direction*：延续万物阁标志性的“海盐毛玻璃（Sea-Salt Glass）”轻透二次元社交美学，结合简洁克制的专业编辑台质感，保持轻重主题（Light / Dark Mode）双态完整对比度。
  - *Color Palette & Mood*：
    - 60% 主画布：日间清透雪白与冷灰梯度（`bg-slate-50` / `bg-white`），夜间深海夜空石板蓝（`bg-slate-950` / `bg-slate-900`）。
    - 30% 结构层：半透明毛玻璃浮层与 `1px` 细边分割（`border-slate-200/80` / `dark:border-slate-800`），避免卡片套卡片的厚重嵌套。
    - 10% 交互强调：海盐天蓝到紫罗兰渐变主操作按钮（`sky-500` -> `indigo-500` / `purple-500`），语义状态配对明确文字与图标标签。
  - *Typography & Hierarchy*：使用现代无衬线字体栈搭配 `tabular-nums` 等宽数字展示人数、时间、裁剪角度与缩放比例；所有导航项与操作按钮严格单行排版（`whitespace-nowrap shrink-0`），标题使用平衡换行防止孤立尾字。
  - *Component Styling & Layout*：
    - 全面采用 **Flexbox 弹性布局**（`flex flex-col min-h-0 flex-1`）与断点响应式容器，确保移动端单手拇指热区（触控目标 $\ge 44\times 44\text{px}$、底部吸底栏总高度 $\le 15\%$ 视口）、平板双栏拆分与桌面三栏宽屏工作区均无溢出或遮挡。
    - 元数据与标签采用无胶囊的纯文本分隔（`·` / `/`），仅交互式筛选与模式切换使用分段按钮。

- **Interactive Feedback & Motion**：
  - 仅对 `transform`、`opacity`、`filter` 实施 $\le 200\text{ms}$ 的轻量微交互过渡；数据加载统一提供骨架屏占位，AI 群内思考中展示柔和的“某 AI 角色正在构思台词…”实时状态提示，所有异步请求均配置明确错误提示与重试按钮。

---

### 3. Key Product Decisions & Trade-Offs

- **Decision 1（群聊与 AI 角色的存储融合策略）**
  - *Chosen Approach*：在 Supabase 中扩展 `ai_personas`（支持 `creator_user_id` 归属与 `is_public` 共享标记）、`ai_messages`（1v1 持久历史）、`room_ai_members`（群聊挂载 AI 角色关联表），并在群消息 `messages` 表的 `metadata` 中标准化记录 `speakerMode`（`'character' | 'self'`）及 `senderAiPersonaId`。
  - *Why*：复用现有群聊 Realtime 订阅与分页拉取链路，所有在线群成员无需额外通道即可实时看到 `@AI` 生成的角色发言；同时明确区分 `character` 与 `self` 发言标签，让 AI 阅读上下文时能准确分辨“谁在入戏、谁在场外讨论”。
  - *Alternatives Considered*：为群内 AI 单独建表并前端合并渲染——会导致消息时间线排序混乱与分页断层，故不采用。

- **Decision 2（全端 Onboarding 与 Joyride 导览协调机制）**
  - *Chosen Approach*：用单一响应式的 `OnboardingModal` 替代旧版碎片化的桌面/移动端双弹窗，并以 Supabase `profiles.onboarded` 为准（结合用户维度的导览完成标记）控制首次启动与设置页重播；`react-joyride` 导览仅在 Onboarding 真正关闭后启动，且在渲染每一步前动态过滤当前 DOM 中存在的目标选择器并监听视口 Resize 自动重定位。
  - *Why*：彻底解决旧版桌面/移动端两套引导逻辑打架、Joyride 在平板/小屏下找不到节点卡死或遮罩漂移的问题。
  - *Alternatives Considered*：保留两套独立的引导弹窗继续打补丁——维护成本高且在平板与桌面缩窗场景下极易触发双重弹窗。

- **Decision 3（全能裁剪器 Canvas 流水线 & 原生兼容导出）**
  - *Chosen Approach*：基于 `react-easy-crop` 扩展交互选区，并重写离屏 HTML5 Canvas 合成引擎，按顺序叠加“几何旋转/镜像 -> 像素滤镜 -> 文字贴纸矢量渲染”，输出同时包含 `Blob`（直传 Cloudinary/Capacitor 文件系统）与 `dataUrl`（即时预览）。
  - *Why*：纯前端零服务端依赖，支持透明背景表情包（PNG）与高清头像（JPEG/WebP）双格式，且接口签名对未来 Capacitor 原生相册/相机插件完全兼容。
  - *Alternatives Considered*：引入重型第三方图片编辑器 SDK——包体积过大且难以融入海盐毛玻璃主题风格。

- **Decision 4（万物阁定制扫码器替代方案）**
  - *Chosen Approach*：保留底层纯解码引擎（`html5-qrcode` 的 Headless 扫描与图片解码能力），彻底接管并重绘取景 UI、权限引导、切换摄像头/闪光灯、相册识别及手动口令兜底面板，统一封装为全端一致的万物阁扫码模态框（在桌面、平板和手机端均可直接唤醒）。
  - *Why*：避免不同手机浏览器或系统自带扫码组件样式割裂或被拦截，同时确保桌面/无摄像头设备也能通过“相册上传二维码”和“口令粘贴”完成扫码闭环。

---

### 4. Technical Architecture & Data Strategy *(Technical Reference)*

- **Architecture & Component Diagram**：

```
┌─────────────────────────────────────────────────────────────────────────┐
│                     响应式布局外壳 (Flexbox + Breakpoints)                │
│  [Mobile <768px]          [Tablet 768~1023px]        [Desktop >=1024px] │
│  底栏/抽屉 + 全屏视图       可折叠侧栏 + 双栏工作区     常驻导航 + 三栏工作区│
└───────────────────────────────┬─────────────────────────────────────────┘
                                │
         ┌──────────────────────┼──────────────────────┐
         ▼                      ▼                      ▼
┌─────────────────┐   ┌──────────────────┐   ┌───────────────────────┐
│ 统一引导与导览   │   │  核心社交与对戏   │   │  通用媒体与扫码工具    │
│ • Onboarding向导 │   │ • 群聊(IC/OOC+@AI)│   │ • 图片裁剪贴纸编辑器    │
│ • Joyride自适应 │   │ • 自定义AI对戏室  │   │ • 万物阁定制QR扫码器    │
└────────┬────────┘   │ • 好友与私聊体系  │   │ • (彻底移除小游戏/活动) │
         │            └────────┬─────────┘   └───────────┬───────────┘
         │                     │                         │
         └─────────────────────┼─────────────────────────┘
                               ▼
┌─────────────────────────────────────────────────────────────────────────┐
│               Supabase BaaS + Edge Proxy + Cloudinary                   │
│  • Auth & Profiles (onboarded, is_tour_completed, GRANT+RLS 完整权限)   │
│  • AI体系 (ai_personas, ai_messages, room_ai_members -> ai-proxy)       │
│  • 社交体系 (rooms, room_members, messages, friendships, notifications) │
│  • 媒体存储 (Blob / File -> Cloudinary CDN)                              │
└─────────────────────────────────────────────────────────────────────────┘
```

- **Data Model & State**：
  - **账户与引导**：`profiles` 补全 `onboarded`、`is_tour_completed`、`theme`、`notifications`、`sound_enabled`、`default_translate`、`birthday`、`zodiac`、`equipped_items` 等字段及 `GRANT` + RLS 权限，杜绝权限报错与引导状态不同步。
  - **自定义 AI 与群内共戏**：
    - `ai_personas`：存储 AI 名称、头像、人设背景、性格、回复风格、开场白、创建者 ID（`user_id`）及是否公开。
    - `ai_messages`：存储 1v1 自定义 AI 对戏记录，按 `(user_id, ai_persona_id)` 隔离并按时间顺序拉取。
    - `room_ai_members`：记录某个群聊内由群主/管理员邀请挂载的 AI 角色列表。
    - `messages`：通过 `metadata` 字段区分 `speakerMode`（`'character'` 角色扮演说 / `'self'` 本人场外说）、`mentions`（含 `@AI` 目标）与 `senderAiPersona` 信息。
  - **好友系统**：基于 `friendships` 表（绑定 `user_id`、`friend_user_id`、`persona_id`、`friend_persona_id`、`status`、`request_message`）实现好友请求收发、状态实时推送、按角色名/好友码搜索、删除及私聊房间直连。

- **Interactive Component & State Mapping**：
  - **响应式布局与导航清理**：重构移动端、平板端与桌面端外壳的 Flexbox 高度链（`h-[100dvh] flex flex-col overflow-hidden` + `min-h-0 flex-1`），清理所有活动中心与小游戏路由、组件、API 及菜单入口，并将万物阁 QR 扫码入口统一挂载到三端顶部/侧边快捷栏。
  - **引导与导览联动**：Onboarding 完成后原子写入 `profiles.onboarded = true` 并触发全局刷新；`react-joyride` 依据当前视口类型切换步骤配置，并在进入时检测 DOM 节点就绪度（缺失元素自动跳过该步）以及窗口变化时同步刷新定位。
  - **群聊 `@AI` 上下文组装流**：
    1. 用户发送消息前选择“角色说”或“本人说”，消息入库并立即通过 Realtime 广播；
    2. 检测到消息 `@` 了群内已挂载的 AI 角色 → 提取最近 20 条群消息 → 格式化为带身份标签的剧本上下文（`[角色扮演 · 角色名]: ...` / `[本人场外 · 用户名]: ...`）→ 调用 Supabase Edge Function `ai-proxy`；
    3. 收到 AI 回复后由触发端以该 AI 角色身份写入 `messages`（标记为 AI 角色发言），所有群成员即时可见，并附带加载占位与失败重试处理。
  - **媒体裁剪与扫码流程**：
    - 图片裁剪器接收文件或图片源，完成预设比例/旋转/翻转/滤镜/文字贴纸编辑后，同时向上游回调 `Blob` 与 `Base64`（供头像、表情包管理、群头像、AI 角色头像通用）。
    - QR 扫码器统一处理摄像头初始化失败降级提示、相册文件解析以及手动粘贴解析，识别结果交由统一路由分发器执行（进群、加好友、打开资料或安全外链）。
