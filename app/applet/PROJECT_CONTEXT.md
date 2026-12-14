# 项目概览 (Project Overview)
- **项目名称与核心目标**：OmniGe (万物阁) 是一个集成了多角色的 AI 互动社区与沉浸式社交平台，提供群聊/私聊、角色审核与管理、4级用户权限系统、举报中心、AI 共演伙伴、全局音乐播放器与动态歌词、头像更换与裁剪工坊及个性化社交空间。
- **技术栈与关键依赖**：
  - 前端：React 18/19, Vite, TypeScript, Tailwind CSS, Framer Motion, React Router.
  - 后端 / 数据库：Supabase (PostgreSQL 15+, Realtime, Auth, RPC), Cloudinary (媒体上传/代理).
  - AI SDK: `@google/genai` (Google GenAI API).
  - 重要环境变量：`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_CLOUDINARY_CLOUD_NAME`, `VITE_CLOUDINARY_UPLOAD_PRESET`, `GEMINI_API_KEY`.

# 目录与核心文件职责 (File Structure)
- `client/src/App.tsx`：根应用入口与路由挂载点。
- `client/src/main.tsx`：React 应用渲染入口。
- `client/src/contexts/`：包含 `AppDataContext`, `AuthContext`, `MusicPlayerContext`, `ChatOriginContext`, `CropDraftContext` 等全局状态管理。
- `client/src/components/chat/`：包含聊天室 (`ChatHome.tsx`), 私聊 (`PrivateChat.tsx`), 消息气泡、音乐卡片、语音输入及音乐搜索模态框。
- `client/src/components/persona/`：角色管理、创建、详情与主页设置、角色重名检查与管理员审核面板。
- `client/src/components/common/`：通用组件，如 `AvatarUpload`（头像更换与裁剪）、`GlobalMusicPlayerBar`、`ImageCropperModal`。
- `client/src/services/`：API 封装、Supabase 客户端、Cloudinary 上传、Socket 实时消息、通知服务 (`Notification.ts`)。
- `server.ts`：Express 后端服务，挂载 Vite 中间件与 API 代理路由。

# 已完成功能与当前进度 (Completed & Current Status)
- **多角色社交与 AI 共演**：支持创建自定义角色/OC、与 AI 或好友实时群聊、私聊互动、置顶消息、@AI 伙伴等。群聊列表实时同步最新消息摘要与未读数。
- **角色审核与 4 级权限体系**：
  - 角色创建时重名检测与待审核队列（普通、原创、AI 角色全部进入待审核）。
  - 用户权限调整：`user` (普通), `admin` (管理员：面板、冻结 user、审核举报与角色、建 user 邀请码), `super_admin` (超级管理员：建 admin 邀请码、永久封禁 user、冻结 admin 一小时), `owner` (所有权限：建 super_admin/owner 邀请码、专属封禁除 owner 外所有账号)。
- **全局音乐播放器与歌词视频优化**：
  - 嵌入 iframe 保持持久化挂载，切换“收起/歌词/视频”模式时永不重置播放源与进度。
  - 响应式自适应面板高度 `max-h-[min(62dvh,460px)]`，视频区域 `max-h-[180px]`，完美适配手机端与电脑浏览器。
- **聊天体验与系统通知优化**：
  - 彻底清理 `useLongPress` 渲染日志狂刷问题。
  - 首次加载与刷新时采用 `requestAnimationFrame` + `behavior: 'auto'` 准确贴底防乱飞。
  - 接入浏览器原生通知与 Service Worker `registration.showNotification` 推送。
- **头像管理与裁剪工坊**：支持 JPG/PNG/GIF 全屏裁剪工坊与账号/角色头像更换。

# 开发规范与禁止修改红线 (Constraints & Do-Not-Touch)
- **TypeScript 与样式规范**：严格使用 TypeScript，样式统一采用 Tailwind CSS（全局 `@import "tailwindcss";`），严禁内联样式或分离 CSS 文件。
- **角色昵称不可变**：角色主页设置中昵称为只读，仅允许修改签名/个性签名。
- **头像删除限制**：严禁恢复“删除头像”功能，仅允许通过裁剪工坊更换头像。
- **PWA & Service Worker**：音视频与 Cloudinary 代理请求必须保持 `NetworkOnly`，不可走缓存拦截。

# 已知问题与下一步待办 (Known Issues & Next Steps)
- **已知问题**：部分复杂网络环境下的 Supabase 实时连接偶发断开后需自动重连优化。
- **下一步待办**：后续增设用户/角色历史头像选择库、增强离线 PWA 离线缓存策略及进一步优化大图加载性能。
