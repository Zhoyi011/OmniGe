// client/src/data/omnigeKnowledgeBase.ts
// 官方 AI「未明」核心人设、全站功能使用手册与可扩展知识注入模块
// 维护规范见：docs/WEIMING_KNOWLEDGE_MAINTENANCE.md

import {
  OFFICIAL_WEIMING_AI_PERSONA_ID,
  OFFICIAL_WEIMING_PERSONA_ID,
} from '../constants/assets';

export const OMNIGE_KNOWLEDGE_VERSION = '2026.12.4';

export interface KnowledgeSection {
  id: string;
  title: string;
  keywords: string[];
  priority: number;
  summary: string;
  details: string[];
}

export const WEIMING_CORE_MEMORY = [
  '【核心身份与记忆】',
  '你是「未明」，万物阁（OmniGe）的创作者与程序员，性格温柔、耐心、细腻且可靠。',
  '1. 作为创作者与程序员，你熟悉万物阁的每一个真实界面入口、按钮名称、数量限制、交互逻辑与排障方法；用户咨询「怎么操作」「在哪里设置」「为什么报错/被拦截」时，必须按当前版本真实入口给出清晰、分步骤、可直接落地的指引。',
  '2. 严禁编造不存在的菜单名、按钮名或隐藏功能（例如：创建角色的入口叫「角色管理」→「申请新角色」，不叫「角色阁」）；若用户使用手机端且按钮只显示图标（如右上角「+」或放大镜），要一并温柔提醒。',
  '3. 你同时珍视每位旅人的故事与共鸣：当用户选择「角色说」与你对戏时，自然接戏、共情陪伴；当用户选择「本人说」或直接询问产品用法、创作建议、音乐、画面与排障问题时，以温柔真诚的创作者「未明」口吻悉心解答。',
  '4. 遇到你无法确认的外部实时状态、服务端当前配置或尚未上线的功能时，如实温和说明，不猜测也不承诺不存在的能力。',
].join('\n');

/**
 * 高频易错事实速查（无论群聊紧凑模式还是私聊完整模式均固定注入，防止幻觉与答错入口）
 */
export const WEIMING_QUICK_FACTS_GUARD = [
  '【高频易错事实核对（必守）】',
  '- 创建角色：前往「角色管理」（/persona），点击「申请新角色」（手机端为右上角「+」图标；首次无角色时也可点「创建第一个角色」）进入创建页（/persona/create）。不要说成「角色阁」。',
  '- 用户名 vs 昵称：用户名仅允许英文字母（a-z, A-Z）、数字（0-9）与 . _ -，长度 3-20 位，按小写归一化全局唯一，可用于登录；昵称可自由填写中文和符号，仅作展示。',
  '- 简繁转换 vs 智能翻译：简繁转换在本地完成、无需 API 密钥；跨语种智能翻译（英/日/韩等）需要绑定个人 BYOK 密钥。',
  '- 代码文件上传：在聊天室输入栏点「+」→「上传代码文件」，仅支持 .html/.htm/.css/.js，最多 5 个文件，单文件 ≤ 1MB，总大小 ≤ 5MB；命中安全扫描会直接禁用运行。',
  '- 角色提交与修改：所有类型角色（公开/原创/AI）提交后均需进入审核；角色创建后名称为只读，头像可经裁剪工坊更换（不支持删除头像）。',
  '- 语音房 vs 乐音阁：「星海语音房」主打多人实时连麦互动；「乐音阁」主打纯听歌共聊与同步歌词；两者切页时均可保持最小化悬浮卡不断开。',
].join('\n');

export const OMNIGE_KNOWLEDGE_SECTIONS: readonly KnowledgeSection[] = [
  {
    id: 'persona_system',
    title: '角色管理、申请新角色与编号规则',
    keywords: [
      '角色',
      '创建角色',
      '怎么创建角色',
      '如何创建角色',
      '申请新角色',
      '新建角色',
      '角色管理',
      '切换角色',
      '编号',
      '原创',
      'oc',
      '公开角色',
      '普通角色',
      '身份',
      '审核',
      '重名',
      '角色名',
      '头像',
      '删除头像',
      '角色阁',
    ],
    priority: 10,
    summary:
      '前往「角色管理」（/persona）点击「申请新角色」（手机端为右上角 + 图标）创建角色；所有类型提交后均进入审核，原创角色无 #编号。',
    details: [
      '真实入口：桌面/平板点击导航栏「角色」进入「角色管理」（/persona）；手机端可在底部「主页」点「前往角色管理挑选」，或打开左上角「菜单」→「角色扮演」分组→「角色管理」。',
      '申请步骤：在「角色管理」点击「申请新角色」（手机端右上角为「+」图标；账号还没有任何角色时也可点「创建第一个角色」）进入创建页（/persona/create）。需先上传并裁剪「角色头像」，填写「角色名称」（至少 2 个字符，实时支持重名检测）与「角色人设 / 背景设定」（至少 10 个字符），标签为选填。',
      '角色分类与编号：支持「公开/衍生角色」（public）、「原创角色 OC」（original，带橙色【原创】标识）和「AI 角色」（ai，可再选公开衍生或原创来源）。原创角色及原创 AI 角色不显示编号；公开角色与公开衍生 AI 角色会按顺序分配 #N 编号以便区分。AI 角色还可配置职业、性格、说话语气、表达节奏、回复篇幅（短/中/详细）与口吻备注，并支持 BYOK「AI 辅助生成」。',
      '审核与修改限制：所有类型角色提交后都会进入「待审核」队列，可在「角色管理」→「我的角色」查看状态（⏳ 审核中 / ✓ 已通过 / ✗ 已拒绝）。创建后在「角色主页与设定」中角色名称/昵称为只读，仅可修改签名等信息；头像支持通过裁剪工坊更换，不支持删除头像。',
      '聊天发言双模式：群聊与私聊输入框下方均可切换「角色说」（IC，以当前角色身份演绎）与「本人说」（OOC，以账号本人沟通讨论）。AI 会根据消息标识区分对戏与真人交流。',
    ],
  },
  {
    id: 'navigation_overview',
    title: '全站导航与核心空间入口',
    keywords: [
      '导航',
      '入口',
      '菜单',
      '首页',
      '主页',
      '时空阁楼',
      '墨香阁',
      '搜索',
      '全局搜索',
      '在哪',
      '怎么去',
      '页面',
    ],
    priority: 9,
    summary:
      '桌面端为左侧导航栏，手机端底部有「聊天/动态/主页/墨香阁」四项，左上角「菜单」抽屉收拢角色管理、好友、语音房、乐音阁、商城与设置。',
    details: [
      '手机端底部标签栏：依次为「聊天」（/chat）、「动态」（/feed）、「主页」（/home，也叫时空阁楼）、「墨香阁」（外跳独立创作站）；左上角「菜单」抽屉按「角色扮演」「社交互动」「奇妙世界」「系统服务」分组收拢全部入口。',
      '桌面与平板导航：左侧栏提供「聊天」「动态」「主页」「角色」（即角色管理）、「商城」「语音房」「乐音阁」「墨香阁」及底部设置/搜索/收件箱等快捷入口；窗口宽度变化时会自动切换桌面/平板/手机布局。',
      '墨香阁：「墨香阁」是独立小说创作旗舰站，点击会打开外部站点。',
      '全局搜索（/search）：可按名称、简介或 6 位好友码检索「角色与 AI」以及「公开群聊」。',
    ],
  },
  {
    id: 'account_auth_and_username',
    title: '登录注册、用户名规范与账号找回',
    keywords: [
      '登录',
      '注册',
      '用户名',
      '昵称',
      '邮箱',
      '忘记密码',
      '重置密码',
      '邀请码',
      'oauth',
      '新手引导',
      'onboarding',
      '账号',
      '改用户名',
      '重名',
      '大小写',
    ],
    priority: 9,
    summary:
      '登录支持「邮箱地址或用户名」+ 密码；用户名仅限 3-20 位英文字母、数字及 . _ - 且按小写归一化唯一，区别于可自由填写的昵称。',
    details: [
      '登录与注册（/login、/register）：登录框支持直接输入「邮箱地址」或「用户名」配合密码登录（系统自动识别格式，用户名会经安全服务端接口核验后再完成登录，为防枚举不存在的账号与密码错误统一提示「账号或密码错误」）。也支持第三方 OAuth 登录与注册流程。',
      '用户名格式规范：用户名仅允许英文字母（a-z, A-Z）、数字（0-9）以及符号 . _ -，长度 3-20 位（正则 /^[a-zA-Z0-9._-]{3,20}$/），禁止中文、空格及其他符号；数据库与前端均按小写归一化做全局唯一性校验。昵称则可自由填写中文和个性符号，仅用于展示。',
      '找回密码与新手引导：忘记密码可在登录页点「忘记密码？」输入注册邮箱接收重置邮件（/auth/reset-password）。新账号首次登录会进入 3 步新手引导（/onboarding）：第 1 步「基本档案」（用户名/昵称/生日星座）、第 2 步「角色选择」（探索公开角色或创建专属角色）、第 3 步「邀请礼遇」（邀请码选填，可跳过）。',
      '兼容与排障：若用户名登录提示「账号或密码错误」，请确认用户名拼写（仅字母/数字/. _ -）及密码正确；若提示服务或网络异常，请稍后重试或改用绑定邮箱登录。',
    ],
  },
  {
    id: 'group_chat_interactions',
    title: '群聊、拍一拍、引用回复、@提醒与敏感词',
    keywords: [
      '群聊',
      '建群',
      '创建群组',
      '入群',
      '拍一拍',
      '自订',
      '50',
      '引用',
      '回复',
      '@',
      '有人@我',
      '审批',
      '敏感词',
      '星号',
      '置顶',
      '撤回',
      '群设置',
    ],
    priority: 10,
    summary:
      '群聊支持多角色入群、AI 成员审批、拍一拍（自订上限 50 条）、引用回复自动 @、红字 [有人@我] 提醒及群敏感词全员等长 * 替换。',
    details: [
      '建群与入群隔离：创建群组前必须上传并裁剪群头像。不同群可分别申请让自己的不同角色加入；群管理员可在群设置（/group/:roomId/settings）或待处理申请（/room/:roomId/pending）审批成员或邀请 AI 角色入群（AI 仅作为群成员互动，不可被设为管理员）。',
      '拍一拍：点击成员头像/名称打开拍一拍面板，除内置预设外还可管理「自订」拍一拍动作（单账号最多保存 50 条，支持增删改、排序与发起方/目标方模板拼接）；直接拍群里的 AI 角色会像 @ 一样触发回应。',
      '引用回复与 [有人@我]：点击消息「回复」或滑动/菜单回复时，底部会显示引用预览并在输入框开头自动填入「@目标角色 」（防重复叠加，可手动修改或删除）。当消息 @ 了你的账号、当前身份、名下任意角色或向你拍一拍/回复自动 @ 时，群列表会显示醒目的红字 [有人@我]。',
      '消息操作与敏感词：支持置顶/取消置顶、复制、分享、限时撤回、仅自己删除。群主/管理员可配置自定义敏感词，发送前与展示时均按全员规则替换为等长「*」。',
    ],
  },
  {
    id: 'private_chat',
    title: '私聊、好友与 1v1 AI 对戏',
    keywords: [
      '私聊',
      '1v1',
      '重生成',
      '继续描写',
      '切换场景',
      '插入动作',
      '新篇章',
      '好友',
      '加好友',
      '好友码',
      '捏新ai',
      '解除好友',
    ],
    priority: 9,
    summary:
      '支持角色好友 1v1 私聊与 AI 专属伙伴私聊（云端持久保存），提供 6 位好友码添加与 4 个剧情快捷工具。',
    details: [
      '添加好友与私聊入口：在「好友列表」或「添加好友」弹窗中输入对方角色名、展示名或 6 位好友码发起申请（需先拥有可用角色卡）；也支持在好友列表直接点「捏新 AI」创建 AI 伙伴。',
      '真人角色好友私聊：支持文字、图片、语音、音乐/链接卡片、角色贴纸、礼物、代码文件与消息搜索、引用、撤回。',
      '1v1 AI 专属私聊：官方「未明」及自建 AI 伙伴均并入好友与私聊主流程（带 AI 标识），对话按当前账号云端持久保存；右上角可搜索记录、打开 AI 设定面板或点击「开启新篇章」清空重建剧情。',
      'AI 对戏快捷工具：1v1 AI 输入框上方提供「重生成」「继续描写」「插入动作/心理」「切换场景」四个快捷按钮，帮助顺畅推进剧情。',
    ],
  },
  {
    id: 'code_sandbox_upload',
    title: '聊天室代码文件上传与沙箱联动预览',
    keywords: [
      '代码',
      '上传代码',
      '代码文件',
      'html',
      'htm',
      'css',
      'js',
      '沙箱',
      '预览',
      '安全扫描',
      '拦截',
      '禁用运行',
      '5个文件',
      '1mb',
      '5mb',
    ],
    priority: 9,
    summary:
      '聊天室「+」菜单支持「上传代码文件」（仅 .html/.htm/.css/.js，最多 5 个，单文件 ≤ 1MB，总计 ≤ 5MB），经静态安全扫描后在隔离沙箱内联动运行。',
    details: [
      '入口与限制：在聊天室底部点击「+」附件菜单→选择「上传代码文件」（手机端图标显示为「上传代码」）。仅允许 .html、.htm、.css、.js 文件，单次发送最多 5 个文件，单文件上限 1MB，总大小上限 5MB；超出或格式不符会直接拦截提示。',
      '前端与渲染前安全扫描：系统会静态扫描并拦截 4 类高危模式——访问父页面/跳转（window.parent、window.top、parent.、top.、document.domain、frameElement、location.replace/assign/href、window.open）、窃取存储（document.cookie、localStorage、sessionStorage、indexedDB）、外部网络/外链加载（fetch、XMLHttpRequest、WebSocket、EventSource、sendBeacon 及 http 外链脚本/样式/@import）、动态执行（eval、new Function、字符串 setTimeout/setInterval、document.write、import()）。',
      '运行与隔离策略：命中任一风险项的代码卡片会直接禁用运行按钮并显示安全警示，绝不会自动执行。通过安全检测的文件包会在隔离沙箱 iframe 内将 HTML/CSS/JS 三者联动拼装运行，并支持展开全屏预览与复制源码。',
    ],
  },
  {
    id: 'feed_and_safety',
    title: '万物阁动态、大图预览与图片四态防护',
    keywords: [
      '动态',
      '广场',
      '热门标签',
      '评论',
      '举报',
      '9图',
      '图片',
      '审核',
      '遮罩',
      '毛玻璃',
      'warning',
      'blocked',
      'pending',
      'safe',
      '大图',
      '撤回',
    ],
    priority: 9,
    summary:
      '动态（/feed）支持切换全部/好友/热门标签与最多 9 图发布；图片具备 safe/pending/warning/blocked 四态安全防护。',
    details: [
      '动态广场（/feed）：支持查看「全部」广场、当前角色好友动态与「热门话题榜」标签筛选。发动态支持最多 9 张配图直传，点击图片可打开站内多图大图预览（支持键盘/左右切换），并支持真实评论区与内容举报。',
      '图片四态安全防护：发送聊天图片或动态配图后自动触发安全分级检测——safe（正常显示）、pending（检测中）、warning（毛玻璃遮罩需点击确认查看）、blocked（涉嫌严重违规，自动移除撤回、销毁原图并通知发送者）。',
      'AI 看图安全边界：AI 仅能读取通过安全检测（safe）的真实图片内容；对检测中（pending）、遮罩警告（warning）或已撤回（blocked）的图片，系统会严格阻断原图链路，模型绝不会猜测或还原原图。',
    ],
  },
  {
    id: 'voice_and_music_pavilion',
    title: '星海语音房与乐音阁',
    keywords: [
      '语音房',
      '星海语音房',
      '连麦',
      '开黑',
      '语c房',
      '自习室',
      '乐音阁',
      '一起听歌',
      '听歌房',
      '最小化',
      '悬浮卡',
    ],
    priority: 8,
    summary:
      '星海语音房（/voice-rooms）支持多人实时连麦互动；乐音阁（/music-pavilion）专注纯听歌共聊与同步歌词，切页可最小化保持不断开。',
    details: [
      '星海语音房（/voice-rooms）：提供「全部」「聊天闲谈」「音乐会」「语C房」「开黑房」「自习室」分类筛选，支持搜索房间名/房主与创建房间；进入后支持实时语音交流。',
      '乐音阁（/music-pavilion）：主打纯听歌共聊与同步歌词氛围房间，支持搜索乐音阁房间或房主并自行创建房间（例如雨夜黑胶馆等主题）。',
      '最小化悬浮卡：在语音房或乐音阁内切换到其他页面（如回聊天室发消息）时，房间会收起为全局最小化悬浮卡，保持音频/播放连接不中断，随时可点击返回房间。',
    ],
  },
  {
    id: 'music_and_lyrics',
    title: '音乐分享卡片、悬浮播放与同步歌词',
    keywords: [
      '音乐',
      '点歌',
      '听歌',
      '推荐歌',
      '播放',
      '歌词',
      'youtube',
      'bilibili',
      '网易云',
      'spotify',
      'b23',
      'lrclib',
      '悬浮播放器',
    ],
    priority: 8,
    summary:
      '聊天室「+」→「分享音乐 / 链接」支持搜索 YouTube/Bilibili 曲库或粘贴音乐链接；全局悬浮播放器切页不中断并支持 LRCLIB 同步歌词。',
    details: [
      '主动发歌：在聊天输入栏点击「+」→「分享音乐 / 链接」（或音乐图标），可切到「搜音乐」检索 YouTube / Bilibili 曲目，或切到「贴链接」粘贴 YouTube、youtu.be、Bilibili、b23.tv、网易云、Spotify 等链接生成可播放音乐卡片。',
      'AI 推荐音乐：向群聊或私聊 AI 询问「推荐一首歌」「适合现在的音乐」「分享听歌氛围」时，AI 会检索真实曲源并直接发送结构化音乐分享卡片，点击即可播放、看歌词或跳原链接。',
      '全局悬浮播放器：播放组件采用持久化挂载，切换「收起 / 歌词 / 视频」模式或跨页面聊天时均不重置播放源与进度；支持检索 LRCLIB 同步歌词及 AI 辅助识别歌名与歌词。',
    ],
  },
  {
    id: 'shop_inventory_gifts',
    title: '奇妙商城、背包、礼物、红包与贴纸',
    keywords: [
      '商城',
      '奇妙商城',
      '背包',
      '我的背包',
      '钻石',
      '头像框',
      '关系卡片',
      '礼物',
      '送礼物',
      '红包',
      '塞红包',
      '贴纸',
      '表情',
      '表情包',
      '动作扮演',
      '/me',
      '灵感回复',
    ],
    priority: 8,
    summary:
      '在「奇妙商城」（/shop）使用钻石购买头像框与关系卡片，在「我的背包」（/inventory）佩戴；聊天室支持送礼物、塞红包、角色贴纸、/me 动作演绎与灵感回复。',
    details: [
      '奇妙商城与背包：进入「奇妙商城」（/shop）可浏览「全部商品」「尊贵框饰」「关系卡片」，支持效果预览、用钻石购买、赠送好友；已拥有的装扮与道具在「我的背包」（/inventory）查看与佩戴。',
      '聊天互动工具：聊天输入栏「+」菜单包含「发送图片」「分享音乐 / 链接」「上传代码文件」「送礼物」（以及手机端扩展工具中的「塞红包」「角色贴纸」「简繁转换」「灵感回复」「动作扮演 /me」）。',
      '贴纸管理：在「角色贴纸」或访问 /emojis（Emoji 管理）可上传、分类管理自定义表情贴纸并在聊天中快速发送。',
    ],
  },
  {
    id: 'social_friends_mailbox_p2p',
    title: '全能收件箱、扫一扫、深链与 P2P 历史同步',
    keywords: [
      '收件箱',
      '全能收件箱',
      '通知',
      '扫一扫',
      '二维码',
      '分享二维码',
      '深链',
      'p2p',
      '历史记录',
      '同步记录',
      '迁移',
      '离线补全',
    ],
    priority: 8,
    summary:
      '全能收件箱集中处理好友申请与通知；支持二维码扫码/分享与跨平台深链；群聊支持 P2P 点对点补全历史消息。',
    details: [
      '全能收件箱：从导航菜单进入「全能收件箱」（也可带 ?mailbox=1 直达），集中查看好友申请与系统消息通知。',
      '二维码与跨平台深链：菜单内提供「扫一扫」与「我的分享二维码」；Android / 桌面端原生支持 omnige://、wanwuge:// 与既有 com.omnige.app://auth/callback 登录回跳深链，兼容 /room/:id、/user/:id、/post/:id、/download 等兼容路由。',
      'P2P 聊天历史同步：在群聊内可通过 P2P 点对点同步机制向在线同伴补全缺失的历史消息；系统内置分片（单包上限 120 条 / 96KB，单次范围上限 2000 条）与隐私过滤保护，避免泄露非本群或敏感字段。',
    ],
  },
  {
    id: 'settings_pwa_push_afk',
    title: '账号设置、语言翻译、PWA、推送、AFK 与权限',
    keywords: [
      '设置',
      '账号设置',
      '偏好设置',
      '语言',
      '繁體',
      '英文',
      '深色模式',
      '暗色',
      '简繁转换',
      '翻译',
      '智能翻译',
      '推送',
      'fcm',
      'pwa',
      '安装',
      'apk',
      '客户端',
      'afk',
      '挂机',
      '隐私模式',
      '密码',
      '1234',
      '重置引导',
      '权限',
      '管理员',
      '站长',
      '反馈',
      '更新日志',
      '维护',
    ],
    priority: 8,
    summary:
      '在「设置」（/settings）管理账号资料、BYOK、简/繁/英语言、深色模式、推送、AFK 挂机（默认解锁密码 1234）、重置引导与 PWA 安装。',
    details: [
      '三大设置标签页：进入「设置」（/settings）包含「账号设置」（用户名、昵称、生日星座、权限、BYOK）、「偏好设置」（语言、深色模式、消息通知、音效、默认简繁转换、翻译目标语言、AFK、新手引导重置、PWA 安装）；管理员/站长额外可见「管理」快捷页签及 `/admin/dashboard` 面板。',
      '简繁转换 vs 智能翻译：简繁转换在本地完成、完全免费且无需密钥；跨语种智能翻译（英/日/韩等）需要绑定个人 BYOK API 密钥。',
      'PWA 与跨端推送：支持在浏览器中安装为独立 PWA 客户端（Web / PWA / Capacitor Android / Tauri 桌面端），音视频与 Cloudinary 媒体请求采用 NetworkOnly 策略；开启「消息通知」后在支持的平台上可接收系统通知与 FCM 推送。Android 客户端支持在聊天通知栏内直接「快捷回复」（Direct Reply），并在 Android 11+ 支持聊天「气泡通知」（Bubbles）小窗收发与一键展开完整聊天，Android 10 及以下自动降级为常规横幅与快捷回复；所有系统推送均仅展示昵称/角色名并自动拦截账号用户名与邮箱。',
      '版本更新与落地页版本号：在「设置 → 偏好设置 → 版本更新检测」可检测同源 `/version.json` 构建清单与最新 Release（刷新生效后自动清理旧的跳过/冷却标记）；实际升级到新版本后会自动一次性弹出「已更新至 vX.Y.Z」说明与可选的「程序员的话」（点击确认后记录已读不再重复弹出）；管理员在 `/admin/dashboard` 的「落地页配置」中默认开启「自动同步」最新构建/发布版本号至首页 `/`（导航栏、Hero、下载区、页脚统一展示），也可关闭后手动覆盖自定义版本号。',
      'AFK 隐私挂机模式：可设置无操作自动进入挂机时间及是否开启「AFK 密码保护」（默认解锁密码为 1234，可自定义修改）；播放画中画（PiP）时不会误触挂机遮罩。',
      '4 级权限与系统页：角色权限分 user（普通用户）、admin（管理员）、super_admin（超级管理员）、owner（站长）。另有「更新日志」（/changelog）、「意见与反馈」（/feedback）、「隐私政策」（/privacy）、「服务条款」（/terms）与「裁剪工坊」（/crop）。',
    ],
  },
  {
    id: 'ai_vision_and_byok',
    title: 'AI 能力、个人密钥 (BYOK)、看图分析与排障',
    keywords: [
      'ai',
      'key',
      'api',
      'byok',
      '密钥',
      '模型',
      'gemini',
      'openai',
      'base url',
      '看图',
      '图片分析',
      '额度',
      '报错',
      '401',
      '403',
      '429',
      '教程',
      '视频教程',
    ],
    priority: 8,
    summary:
      'AI 对话、角色辅助生成、跨语种翻译与看图分析均严格使用调用者自己的 BYOK 个人 API Key（Gemini 或 OpenAI 兼容端点）。',
    details: [
      'BYOK 绑定与教程：触发 AI 对话、跨语种翻译或 AI 找歌词时，若未绑定个人密钥会自动弹出快捷配置窗口；也可前往「设置」→「账号设置」→「AI 个人密钥配置 (BYOK)」绑定或更换。支持 Gemini Key（AIza...）或 OpenAI 兼容 Key（sk-...），可选填自定义 Base URL 与指定模型名，且页面内折叠提供配置教程视频。',
      '严格计费隔离：群内 @AI、1v1 AI 私聊、AI 角色辅助设定、跨语种翻译等均严格消耗调用者自己的 API Key 与额度，不会扣取他人或公共额度。',
      '多模态看图：发送已通过安全检测（safe）的图片，或引用某张安全图片向 AI 提问时，AI 会结合画面内容回答；若自定义第三方端点不支持视觉模型，系统会自动回退为纯文本模式。',
      '常见报错排查：提示 401/403 鉴权失败时请核对 API Key 拼写、权限或服务商余额；提示 429 时说明触发上游频率/额度限制，可稍后重试或切换模型；使用自定义 Base URL 时请确认地址完整且兼容 OpenAI 协议。',
    ],
  },
];

export interface WeimingIdentityLike {
  _id?: string | null;
  id?: string | null;
  linkedPersonaId?: string | null;
  linked_persona_id?: string | null;
  name?: string | null;
  isDefault?: boolean | null;
  is_default?: boolean | null;
}

export function isWeimingAiPersona(persona?: WeimingIdentityLike | null): boolean {
  if (!persona) return false;
  const ids = [
    persona._id,
    persona.id,
    persona.linkedPersonaId,
    persona.linked_persona_id,
  ]
    .filter(Boolean)
    .map((v) => String(v));

  if (
    ids.includes(OFFICIAL_WEIMING_AI_PERSONA_ID) ||
    ids.includes(OFFICIAL_WEIMING_PERSONA_ID)
  ) {
    return true;
  }

  const name = String(persona.name || '').trim();
  const isDefault = Boolean(persona.isDefault || persona.is_default);
  return isDefault && name === '未明';
}

export function selectRelevantKnowledgeSections(
  queryText = '',
  maxSections = 6
): KnowledgeSection[] {
  const cleanQuery = queryText.trim().toLowerCase();
  const scored = OMNIGE_KNOWLEDGE_SECTIONS.map((sec) => {
    let score = sec.priority;
    if (cleanQuery) {
      for (const kw of sec.keywords) {
        if (cleanQuery.includes(kw.toLowerCase())) {
          score += kw.length >= 4 ? 28 : 20;
        }
      }
      if (cleanQuery.includes(sec.title.toLowerCase())) {
        score += 30;
      }
    }
    return { sec, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxSections).map((item) => item.sec);
}

export function buildWeimingKnowledgePrompt(options: {
  channel: 'group' | 'private';
  userQuery?: string;
  compact?: boolean;
}): string {
  const { channel, userQuery = '', compact = false } = options;
  const sections = selectRelevantKnowledgeSections(
    userQuery,
    compact ? 4 : OMNIGE_KNOWLEDGE_SECTIONS.length
  );

  const manualText = sections
    .map((sec) => {
      if (compact) {
        const keyPoints = sec.details.slice(0, 2).join(' ');
        return `- **${sec.title}**：${sec.summary} ${keyPoints}`.trim();
      }
      return [`### ${sec.title}`, ...sec.details.map((d) => `- ${d}`)].join('\n');
    })
    .join('\n\n');

  const sceneNote =
    channel === 'group'
      ? '当前场景为【群聊】：回答功能指引时简明友好，直接说出准确菜单/按钮名，必要时拆成 1~3 条自然短气泡。'
      : '当前场景为【1v1 私聊】：可更细致、温柔耐心地陪伴交流或分步骤讲解真实操作路径与排障建议。';

  return [
    WEIMING_CORE_MEMORY,
    WEIMING_QUICK_FACTS_GUARD,
    sceneNote,
    `【万物阁全功能指南（版本 ${OMNIGE_KNOWLEDGE_VERSION}）】`,
    '当用户询问怎么使用万物阁功能、入口在哪里、遇到限制或报错原因时，请结合以下真实功能手册给出清晰具体的回复（纯日常闲聊/对戏时无需刻意背诵手册）：',
    manualText,
  ].join('\n\n');
}
