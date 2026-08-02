# 万物阁（OmniGe） - 项目上下文文档 (PROJECT_CONTEXT.md)

> 🤖 **AI 架构维护提示**：本文档详细记录“万物阁（OmniGe）”的全局架构、模块划分、文件职责和核心功能点。
> **每次进行代码重构或新功能开发后，必须同步更新本文档**，以确保团队与 AI 伙伴保持一致的项目理解。

---

## 📌 1. 项目概览与架构总结

| 维度 | 技术栈与规格 |
|------|--------------|
| **项目名称** | 万物阁（OmniGe） |
| **应用类型** | 角色扮演 (RP) + 实时多角色群聊/私聊 + AI 智能对戏 + **墨香阁小说平台** + **天仪阁 3D 宇宙** + 钻石经济/商城系统 |
| **前端技术** | React 18 + TypeScript + TailwindCSS + Vite + Framer Motion + Three.js / React Three Fiber |
| **后端技术** | Node.js + Express + MongoDB (Mongoose) + Socket.IO (实时双向通讯) |
| **核心服务** | Cloudinary (图片/纹理/音频 CDN)、Gemini (AI 角色生成与智能对话)、YouTube API (音乐搜索与播控)、Discord Webhook (监控告警) |
| **网络与熔断** | 前端服务层集成了断路器 (Circuit Breaker) 与 15s 超时控制，自动防御网络波动与服务端 5xx 错误 |

---

## 📂 2. 核心文件架构与职责清单

### 🎨 2.1 前端应用 (`client/src/`)

#### 核心配置与入口
- `index.html` / `main.tsx`: 应用单页渲染总入口。
- `App.tsx`: 全局路由配置（包含 Auth, 聊天, 角色, 墨香阁小说, 天仪阁 3D 宇宙, 商店背包等全部页面路由）。
- `vite.config.ts` / `tailwind.config.cjs` / `tsconfig.json`: 前端构建、样式与 TypeScript 编译器配置。

#### 全局状态上下文 (`client/src/contexts/`)
- `AppDataContext.tsx`: 聚合用户全局状态（个人角色列表、当前激活角色、房间列表、未读数、好友与通知等）。
- `AIChatContext.tsx`: 管理 AI 对戏模式的对话历史、当前 AI 角色状态与初始化请求。
- `SocketContext.tsx`: 封装全局 Socket.IO 链接句柄、重连机制与消息事件监听。
- `ThemeContext.tsx`: 处理暗黑/明亮模式切换与持久化。
- `AudioContext.tsx`: 处理音效、背景音乐与朗读播放。

#### 网络服务层 (`client/src/services/`)
- `api.ts`: **核心 HTTP 客户端**。内建统一 JWT Token 注入、401 自动刷刷新机制、断路器熔断保护 (`fetchWithAuth`) 和超时处理。
- `socket.ts`: Socket.IO 客户端建立与通信包装。
- `statsApi.ts`: 用户/角色等级经验 (EXP)、称号与排行榜数据接口。
- `activityApi.ts`: **活动任务与小游戏 API 服务**。封装活动列表、领奖请求及管理端活动配置接口，全面集成 AbortSignal 网络中断控制。
- `diamondApi.ts`: **钻石经济与流水 API 服务**。封装钻石余额、每日签到、连续签到奖励、积分充值与交易流水列表查询，包含 AbortSignal 卸载保护。
- `shopApi.ts`: **商城与背包装备 API 服务**。封装商品列表、重复购买、背包查询、针对角色皮 (Persona) 的装备/卸下扣减、礼物赠送与记录，集成 AbortSignal 取消机制。
- `emojiApi.ts`: **表情包服务 API**。封装自定义表情包、分组管理、常用/收藏及批量操作。
- `linkPreviewApi.ts`: **链接预览 API**。封装单链接与批量链接解析、短链接展开及风险等级获取。
- `translateApi.ts`: **多语言翻译与繁简转换 API**。封装简繁体双向转换、智能繁简检测与 Google 多语言翻译。
- `personaApi.ts`: **角色 Persona API 服务**。封装 Persona 申请、我的角色列表、搜索、守护、亲密关系与动态朋友圈管理，集成 AbortSignal 取消机制。
- `transactionApi.ts`: 钻石流水账单与充值/消费记录接口。
- `musicApi.ts`: **音乐与歌词 API 服务**。封装音乐搜索、视频详情与智能歌词清洗/检索接口。
- `inviteApi.ts`: **邀请码与裂变推荐 API 服务**。封装邀请码绑定 (大写格式化)、个人推荐统计与成功邀请列表获取、管理员特权邀请码 (Admin Grant) 的生成/查询与删除。
- `userApi.ts`: **用户基础与设置 API 服务**。封装用户当前信息查询、个人资料编辑 (昵称/生日/星座) 与个人偏好设置管理。
- `pollingService.ts` / `performanceMonitor.ts`: 轮询心跳兜底与前端性能监控指标收集。

#### 页面与组件模块 (`client/src/` & `components/`)

##### 1. 认证与基础页面 (`auth/`, `common/`, `user/`)
- `Login.tsx` / `LoginNew.tsx`: 支持账号密码、验证码及第三方 Token 的登录视图。
- `Register.tsx` / `InviteCode.tsx`: 注册与邀请码激活验证（包含双轨制特权码/裂变码及 Skip 跳过功能）。
- `ErrorBoundary.tsx`: **全局白屏与死循环防护组件**。挂载于 React 最外层，提供异常隔离与 5 秒内 3 次以上连续死循环重绘强行阻断。
- `MaintenancePage.tsx`: **服务器维护拦截与恢复倒计时页面**。支持自适应动画背景与 Discord 官方社群入口。
- `AvatarFrame.tsx`: 通用角色头像框渲染组件（支持各种动态/高级头像框样式）。
- `SearchPage.tsx`: 全局搜索（搜索房间、角色、小说与用户）。
- `UserList.tsx` / `UserProfile.tsx`: 用户列表展示与个人资料卡。

##### 2. 表情包、富文本与翻译模块 (`emoji/`, `chat/`)
- `EmojiPicker.tsx`: 聊天框表情包选择浮层（分组浏览、搜索、常用与收藏）。
- `EmojiManager.tsx`: 个人表情包管理中心（增删改查、排序、重命名与批量管理）。
- `EmojiUploader.tsx`: 表情包上传弹窗（支持拖拽上传、多图批量处理与容量提示）。
- `EmojiMessage.tsx`: 聊天消息流中的表情包渲染组件（优化 Cloudinary 图像加速与渐进加载）。
- `LinkPreviewCard.tsx` / `LinkPreviewContainer.tsx`: 聊天富文本链接安全预览卡片与容器。
- `TranslatableMessage.tsx`: 支持内嵌翻译、多语言切换、防泄露卸载清理及卡片内嵌渲染（音乐/语音/文本）的智能消息卡片。

##### 3. 聊天与即时通讯 (`chat/`)
- `ChatHome.tsx`: 聊天主界面（包含会话列表、房间创建/加入、消息流渲染）。
- `ChatInput.tsx`: 挂载富文本/Markdown 编辑、表情包选择器、@提及、红红红包发送及附件上传的综合输入框。
- `ChatMessage.tsx`: 消息项卡片（支持气泡框、撤回、翻译、引用回复、红包领取与小游戏交互）。
- `GroupSettings.tsx` / `GroupDetail.tsx` / `RoomSettings.tsx`: 房间/群聊的权限分配、公告设置与成员管理。
- `JoinRoom.tsx` / `PendingRequests.tsx`: 申请加入房间及房主审批面板。
- `AIChat.tsx` / `AIChatRoom.tsx`: AI 角色智能单聊与沉浸式对戏房间。

##### 4. 角色与 Persona 系统 (`persona/`)
- `PersonaManager.tsx`: 用户的多角色集市与卡牌库。
- `PersonaCreate.tsx` / `PersonaDetail.tsx`: 新建角色（背景、性格、三维属性）及角色主页。
- `PersonaList.tsx` / `PersonaSearch.tsx`: 角色的浏览、筛选与全站搜寻。
- `PersonaGuardianList.tsx` / `PersonaRelationships.tsx`: 角色的守护者榜单与角色羁绊关系图谱。
- `PersonaPosts.tsx`: 角色的动态/朋友圈发布与互动评论。

##### 5. 墨香阁小说平台 (`novel/`)
- `NovelHome.tsx`: 墨香阁大厅（热门推荐、分类榜单、最新连载）。
- `NovelDetail.tsx`: 小说详情页（简介、目录、角色联动、打赏榜与评论区）。
- `NovelReader.tsx`: 沉浸式阅读器（支持字体缩放、背景主题切换、自动翻页与打赏红红红包）。
- `NovelEditor.tsx` / `NovelChapterEditor.tsx`: 作者创作中心与章节 Markdown 编辑器。
- `NovelShelf.tsx` / `NovelLeaderboard.tsx`: 我的书架与墨香阁小说排行榜。

##### 6. 天仪阁 3D 宇宙 (`tianyige/` & `planets/`)
- `TianyiGeHome.tsx`: 天仪阁 3D 宇宙探索主视图。
- `SolarSystem3D.tsx` / `Planet3D.tsx`: Three.js 渲染的太阳系与各行星 3D 动态模型。
- `ConstellationView.tsx` / `PlanetDetailModal.tsx`: 星座星图交互与行星详细科普卡片。

##### 7. 商店、背包与经济系统 (`shop/`, `inventory/`, `gift/`, `redpacket/`)
- `Shop.tsx`: 官方商城（出售头像框、挂饰、特效与道具）。
- `Inventory.tsx`: 用户个人背包（道具装备、卸下、赠送与过期时间管理）。
- `GiftModal.tsx`: 角色赠礼对话框。
- `RedPacketModal.tsx` / `RedPacketDetail.tsx`: 聊天室内抢红包、手气最佳与明细面板。

---

## 🛠️ 2.2 后端应用 (`server/src/`)

#### 入口与中间件
- `server.js` / `index.js`: Express 与 Socket.IO 服务启动主文件。
- `middleware/authMiddleware.js`: 校验 JWT 并注入 `req.user`。
- `middleware/adminMiddleware.js`: 校验管理员最高控制权限。
- `middleware/firewall.js`: 接口限流、黑名单封禁与网络防刷中间件。

#### 数据模型 (`server/src/models/`)
- `User.js`: 账号信息、钻石余额、累计经验与系统角色（Admin/User）。
- `Persona.js`: 角色卡（含名字、简介、立绘、关联用户、受守护数与羁绊关系）。
- `Room.js`: 聊天房间/群聊（含成员列表、角色权限、公告与禁言设置）。
- `Message.js`: 聊天消息（含文本、图片、语音、红包引用与撤回标记）。
- `Novel.js` / `Chapter.js`: 墨香阁小说元数据与具体章节内容。
- `ShopItem.js` / `Inventory.js`: 商城商品与玩家背包资产状态。
- `DiamondTransaction.js`: 钻石收支流水记录。
- `Activity.js` / `UserEmoji.js` / `EmojiCategory.js` / `RedPacket.js`: 活动领奖、表情包与分组元数据、红红红包结算模型。

#### 服务层 (`server/src/services/`)
- `emojiService.js`: **表情包与分组业务服务**。封装表情包上限检测、多图批量处理、Cloudinary CDN 资产清理、分组级联处理与使用频率统计。
- `linkService.js`: **链接分析与网页元数据解析服务**。封装 OpenGraph/HTML 元数据抓取、短链接重定向展开、安全/风险域名检测与高并发 LRU 缓存。
- `translateService.js`: **多语言翻译与繁简转换服务**。封装 OpenCC 简繁双向转换、智能简繁体判定、5000ms 超时防阻塞机制、请求去重与 24h LRU 翻译缓存。
- `personaService.js`: **角色 Persona 业务逻辑服务**。封装角色的 CRUD 申请与审核、同名编号 (`sameNameNumber`) 逻辑、守护者与亲密关系建立/解除、朋友圈动态及引导模板激活，严格做用户归属权二次校验与列表 `.select()` 性能优化。
- `diamondService.js`: **钻石经济与签到流水服务**。封装签到防刷锁与自然日重置判定、免费/付费钻石扣加、流水账单 (`TransactionRecord`) 事务同步写入、角色经验联动与带强制分页的交易流水统计。
- `shopService.js`: **商城、背包与装备服务**。封装商品查询与多份重复购买、依赖 `DiamondService.deductDiamonds()` 统一扣算划账、针对角色皮 (Persona) 消耗 1 个道具并绑定的装配逻辑、背包 `quantity` 数量精确管理与礼物赠送流水。
- `activityService.js`: **活动导入与小游戏领奖服务**。封装有效活动查询、管理员活动配置 CRUD、通关防刷限制（时间校验、单用户领奖上限）、基于 `DiamondService.addFreeDiamonds` 的钻石奖励发放及限定头像框自动入库。
- `lyricsService.js`: 歌词检索与智能清洗服务（包含 Gemini 多模型自动降级链、本地正则清洗降级与 LRCLIB 接口融合）。
- `musicService.js`: 音乐/视频搜索服务（封装 YouTube 与 Bilibili 多平台搜索及视频元数据提取）。

#### 路由层 (`server/src/routes/`)
- `emoji.js`: **表情包及分组 API 路由**。解耦移交至 `emojiService` 处理。
- `linkPreview.js`: **链接解析 API 路由**。解耦移交至 `linkService` 处理。
- `translate.js`: **多语言翻译 API 路由**。解耦移交至 `translateService` 处理。
- `auth.js` / `user.js`: 注册登录、RefreshToken 刷新与个人设置。
- `persona.js`: **角色 Persona API 路由**。解耦移交至 `personaService` 处理，保障 REST 契约绝对不变。
- `room.js` / `chat.js`: 房间管理、历史消息拉取与撤回/清除操作。
- `novel.js`: 墨香阁小说的发布、章节更新、阅读数统计与书架同步。
- `shop.js`: **商城与背包 API 路由**。解耦移交至 `shopService` 处理，保证 REST 契约绝对不变。
- `activity.js`: **活动导入与领奖 API 路由**。解耦移交至 `activityService` 处理，保障 REST 契约绝对不变。
- `diamond.js`: **钻石经济 API 路由**。解耦移交至 `diamondService` 处理，保证 REST 契约绝对不变。
- `ai.js` / `aiPersona.js`: 调用 Gemini API 驱动 AI 角色扮演与生成。
- `admin.js` / `debug.js`: 运维管理面板、健康检测与系统日志。

#### 实时通讯层 (`server/src/websocket/` & `services/socketHandler.js`)
- 管理房间加入 (`join_room`)、离开 (`leave_room`)、实时消息广播 (`send_message`)、正在输入状态 (`typing`) 及在线状态感知。

---

## 🔒 3. 重构三大铁律规范

在接下来的重构进程中，所有变更必须 100% 遵守：
1. **接口契约绝对不变（Zero API Breaking Changes）**：严禁改变任何 REST URL 路径、请求参数或返回 JSON 结构，严禁变更 Socket.IO 事件名与传输结构。
2. **零功能删减（Zero Feature Regressions）**：保留全部逻辑分支、边界校验与历史 Bug 修复防护。
3. **单次仅重构一个独立闭环（Single Closed-Loop Standard）**：每次只针对一个指定的子模块进行代码提炼与优化，完成重构后提交改动清单及测试验证 Checklist。

---

## 🚀 4. 最近重大代码大清理与重构履历 (2026-08)

1. **部署架构严格隔离与配置整理**：
   - 前端 (`client/package.json`) 移除了 Mongoose/Nodemailer 等后端库，彻底确保干净的前端 SPA 打包。
   - 后端 (`server/package.json`) 移除了 `framer-motion` 等 UI 依赖。
   - `server/` 根目录下的所有游离测试脚本已统一归集整理至 `server/src/scripts/`。
2. **高颜值注册页面 (`AuthPage.tsx` / `Register.tsx`) 重构**：
   - **邮箱后缀快捷补全 Pills**：输入邮箱时动态提供 `@qq.com`, `@163.com`, `@gmail.com`, `@outlook.com` 一键自动补全。
   - **6 位独立焦点高亮 Focus Cells 验证码 UI**：支持输入自动跳转下一格、退格键自动清空弹回上格、粘贴识别一键填满。
   - **极速注册**：移除繁琐填报，支持仅凭邮箱 + 6 位验证码 + 密码极速完成账号注册。
3. **Onboarding 角色选择与排队机制重构 (`OnboardingModal.tsx` & `PersonaAuditPendingView.tsx`)**：
   - 整合并删除了 redundant 的 `OnboardingWizard`, `OnboardingPersona`, `OnboardingProfile`, `OnboardingRoom`, `OnboardingComplete` 等组件，统一收拢为标准的 `OnboardingModal.tsx`。
   - **拒绝默认预选**：默认不勾选任何角色，必须由用户主动选择。
   - **热门角色实时搜索**：自带实时 input 检索公共角色列表。
   - **自定义角色审核排队界面 (`PersonaAuditPendingView.tsx`)**：提交自定义角色后展示审核排队序号 (`#pos`) 与前方排队人数，并支持“返回重新选择热门角色”。
   - **邀请码页面 UI 优化**：右上角配备醒目的【跳过 (Skip)】按钮。
4. **后端 EmailService 品牌 HTML 邮件规范**：
   - `emailService.js` 适配万物阁 OmniGe 品牌，支持居中 32px 6 位验证码 HTML 邮件与 SMTP 配置（开发环境下在无 SMTP 密钥时自动平滑 fallback 至控制台记录）。
5. **根目录脱壳 (Unwrap) 与纯净三端架构整理**：
   - 彻底解开并清除了嵌套外套 `RP-CHATv1.0-main/` 目录。
   - 提升并归位为干净纯洁的三端架构：`client/` (前端)、`server/` (后端)、`android/` (原生工程)。
   - 整理并清除了根目录下残留的散落配置文件，确保 `client/package.json` 与 `server/package.json` 分别作为前端与后端的唯一依赖配置。
   - 更新了 `dev-orchestrator.js`、`package.json`、`vercel.json` 及 `render.yaml` 构建与部署启动路径。
