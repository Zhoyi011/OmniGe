# 数据库基线 Schema 与迁移梳理说明

## 1. 现状诊断

当前 `supabase/migrations/`（21 个增量脚本 + `20261232_harden_function_search_path.sql`）主要覆盖修复、新功能表与安全加固，**缺少核心基础表的建表基线（Baseline Schema）**。以下核心表未在仓库迁移中出现完整 `CREATE TABLE` 定义：

- `public.profiles`
- `public.personas`
- `public.ai_personas`
- `public.rooms`
- `public.room_members`
- `public.messages`
- `public.emojis` / `public.emoji_categories`
- `public.transactions` / `public.notifications` / `public.feedbacks`
- `public.posts` / `public.post_likes` / `public.gift_records` / `public.shop_items`

因此在新环境从零建库时，仅执行现有 `migrations/` 无法完整复现线上结构，也容易引发前后端字段漂移（例如此前首页查询不存在的 `personas.personality` 列导致 HTTP 400）。

## 2. 导出基线 Schema 的标准步骤

在已安装 Supabase CLI 且拥有目标项目数据库访问权限的本地/CI 环境中执行：

```bash
# 1. 登录并关联项目
supabase login
supabase link --project-ref <YOUR_PROJECT_REF>

# 2. 仅导出 public schema（含表、索引、约束、触发器、RLS 与函数，不含业务数据）
supabase db dump --schema public -f supabase/baseline/public_schema.sql

# 3. 同步生成前端 TypeScript 数据库类型（消除 select('*') 与手写 any 映射风险）
supabase gen types typescript --linked --schema public > client/src/types/database.types.ts
```

> 建议将 `public_schema.sql` 存放在 `supabase/baseline/`（作为审计与重建参考，不要直接插入旧时间戳破坏已执行迁移历史）。

## 3. 公开只读 RLS 策略核查结果

已排查所有包含 `USING (true)` 的 `SELECT` 策略：

| 迁移文件 | 表 | 策略角色 | 评估 |
| --- | --- | --- | --- |
| `20261216_shared_music_lyrics.sql` | `shared_music_lyrics` | `anon, authenticated` | 公开共享歌词缓存，预期只读 |
| `20261217_room_persona_isolation_and_shared_lyrics.sql` | `shared_lyrics` | `anon, authenticated` | 公开共享歌词缓存，预期只读 |
| `20261227_changelogs_sync.sql` | `changelogs` | `anon, authenticated` | 官方公开更新日志，预期只读 |
| `20261218_voice_room_destroy_on_host_exit.sql` | `voice_rooms` | `authenticated` | 仅登录用户可见大厅房间 |
| `20261219_feed_banned_words_and_media_moderation.sql` | `post_comments` | `authenticated` | 仅登录用户可见动态评论 |
| `20261229_security_rls_and_grants_hardening.sql` | `post_likes` | `authenticated` | 仅登录用户可见点赞关系 |

敏感表（`profiles`、`transactions`、`gift_records`、`feedbacks`、`push_tokens`、`system_private_settings`、`auth_identifier_attempts`）均已在 `20261229` 及后续迁移中完成收紧，无 `anon` 全表直读漏洞。
