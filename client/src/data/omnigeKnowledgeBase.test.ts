import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OMNIGE_KNOWLEDGE_VERSION,
  OMNIGE_KNOWLEDGE_SECTIONS,
  WEIMING_QUICK_FACTS_GUARD,
  buildWeimingKnowledgePrompt,
  isWeimingAiPersona,
  selectRelevantKnowledgeSections,
} from './omnigeKnowledgeBase';
import {
  OFFICIAL_WEIMING_AI_PERSONA_ID,
  OFFICIAL_WEIMING_PERSONA_ID,
} from '../constants/assets';

test('isWeimingAiPersona accurately identifies Weiming by ID or default flag', () => {
  assert.equal(isWeimingAiPersona({ _id: OFFICIAL_WEIMING_AI_PERSONA_ID }), true);
  assert.equal(isWeimingAiPersona({ id: OFFICIAL_WEIMING_PERSONA_ID }), true);
  assert.equal(
    isWeimingAiPersona({ linkedPersonaId: OFFICIAL_WEIMING_PERSONA_ID }),
    true
  );
  assert.equal(isWeimingAiPersona({ name: '未明', isDefault: true }), true);
  assert.equal(isWeimingAiPersona({ name: '未明', isDefault: false }), false);
  assert.equal(isWeimingAiPersona({ _id: 'random-id', name: '其他角色' }), false);
});

test('knowledge base uses exact persona creation path and covers all major OmniGe workflows', () => {
  const full = buildWeimingKnowledgePrompt({
    channel: 'private',
    compact: false,
  });

  assert.ok(full.includes(OMNIGE_KNOWLEDGE_VERSION));
  assert.ok(full.includes('创作者与程序员'));
  assert.ok(full.includes('角色管理'));
  assert.ok(full.includes('申请新角色'));
  assert.ok(full.includes('/persona/create'));
  assert.ok(full.includes('不叫「角色阁」') && full.includes('不要说成「角色阁」'));
  assert.ok(full.includes('最多保存 50 条'));
  assert.ok(full.includes('[有人@我]'));
  assert.ok(full.includes('标准 ASCII 上标小字 AI / OC'));
  assert.ok(full.includes('点击跳转到对应角色主页'));
  assert.ok(full.includes('原创角色及原创 AI 角色不显示编号'));
  assert.ok(full.includes('上传代码文件'));
  assert.ok(full.includes('最多 5 个文件') && full.includes('1MB') && full.includes('5MB'));
  assert.ok(full.includes('^[a-zA-Z0-9._-]{3,20}$'));
  assert.ok(full.includes('9 张配图'));
  assert.ok(full.includes('等长「*」'));
  assert.ok(full.includes('简繁体双向互通') && full.includes('防绕过') && full.includes('实时同步'));
  assert.ok(full.includes('safe') && full.includes('warning') && full.includes('blocked'));
  assert.ok(full.includes('500KB') && full.includes('Base64'));
  assert.ok(full.includes('高敏感与违规图片策略'));
  assert.ok(full.includes('该图片为高敏感图片……点击查看'));
  assert.ok(full.includes('本地图片与媒体缓存') && full.includes('清理图片缓存'));
  assert.ok(full.includes('星海语音房') && full.includes('乐音阁'));
  assert.ok(full.includes('导入歌单（YouTube / Spotify / Apple Music）') && full.includes('优先匹配官方 MV'));
  assert.ok(full.includes('手动查找歌词') && full.includes('0–12 秒'));
  assert.ok(full.includes('画中画歌词') && full.includes('Document Picture-in-Picture') && full.includes('区分自然播完与主动暂停'));
  assert.ok(full.includes('搜歌并分享音乐卡片到公屏'));
  assert.ok(full.includes('立即播放') && full.includes('加入待播'));
  assert.ok(full.includes('自动吸附左右安全边缘') && full.includes('退出并解散房间'));
  assert.ok(full.includes('房主不可申请自己的亲密座位') && full.includes('留待嘉宾'));
  assert.ok(full.includes('切换当前发言角色不会自动顶替或改写房主主麦') && full.includes('非房主禁止占用房主主麦'));
  assert.ok(full.includes('最多仅 1 个角色上麦') && full.includes('按去重账号统计真实在房人数'));
  assert.ok(full.includes('静音收听/恢复声音') && full.includes('房内快捷消息'));
  assert.ok(full.includes('同步观影与共享音乐在服务端原子互斥'));
  assert.ok(full.includes('奇妙商城') && full.includes('我的背包'));
  assert.ok(full.includes('头像框装扮规则') && full.includes('装扮与头像框'));
  assert.ok(full.includes('使用并解锁到角色') && full.includes('默认防重复发放'));
  assert.ok(full.includes('不跨角色共享') && full.includes('单选互斥'));
  assert.ok(full.includes('已解锁头像框') && full.includes('静默回退为无框'));
  assert.ok(full.includes('2000×2000 PNG'));
  assert.ok(full.includes('全能收件箱') && full.includes('P2P'));
  assert.ok(full.includes('简繁转换') && full.includes('无需 API 密钥'));
  assert.ok(full.includes('BYOK'));
  assert.ok(full.includes('1234'));
  assert.ok(full.includes('未开启密码时按 ESC') && full.includes('纯只读毛玻璃音乐展示界面') && full.includes('不触发新检索'));
  assert.ok(full.includes('默认仅显示自适应背景亮度的半透明毛玻璃锁头按钮') && full.includes('左右各半（50%/50%）对称垂直居中'));
  assert.ok(full.includes('快捷回复') && full.includes('气泡通知'));
  assert.ok(full.includes('邮箱验证码激活账号') && full.includes('Email not confirmed'));
  assert.ok(full.includes('角色成长与经验') && full.includes('50 + (level - 1) × 25'));
  assert.ok(full.includes('每发送 5 条有效消息获得 1 XP') && full.includes('每日最多获得 10 XP'));
  assert.ok(full.includes('每日上限 6 XP') && full.includes('每日上限 4 XP') && full.includes('总上限 25 XP'));
  assert.ok(full.includes('近期经验记录') && full.includes('仅角色所属账号本人可查看'));
  assert.equal(OMNIGE_KNOWLEDGE_SECTIONS.length, 14);
});

test('selectRelevantKnowledgeSections prioritizes query-matching modules', () => {
  const personaSections = selectRelevantKnowledgeSections('怎么创建角色？在哪里申请新角色？', 2);
  assert.equal(personaSections[0]?.id, 'persona_system');

  const codeSections = selectRelevantKnowledgeSections('怎么上传 HTML CSS JS 代码文件？为什么禁用运行？', 2);
  assert.equal(codeSections[0]?.id, 'code_sandbox_upload');

  const authSections = selectRelevantKnowledgeSections('用户名格式是什么？能用用户名登录吗？', 2);
  assert.equal(authSections[0]?.id, 'account_auth_and_username');

  const patSections = selectRelevantKnowledgeSections('自定义拍一拍最多多少条？有人@我什么时候提示？', 2);
  assert.equal(patSections[0]?.id, 'group_chat_interactions');

  const musicSections = selectRelevantKnowledgeSections('推荐一首歌，怎么搜歌词？', 2);
  assert.equal(musicSections[0]?.id, 'music_and_lyrics');

  const voiceSections = selectRelevantKnowledgeSections('星海语音房和乐音阁有什么区别？退出房间和悬浮卡怎么用？', 2);
  assert.equal(voiceSections[0]?.id, 'voice_and_music_pavilion');

  const safetySections = selectRelevantKnowledgeSections('敏感图片遮罩和动态9图怎么回事？', 2);
  assert.equal(safetySections[0]?.id, 'feed_and_safety');

  const shopSections = selectRelevantKnowledgeSections('奇妙商城买头像框去哪看背包？', 2);
  assert.equal(shopSections[0]?.id, 'shop_inventory_gifts');

  const expSections = selectRelevantKnowledgeSections('角色怎么升级？每日签到加多少经验？聊天几条加经验？', 2);
  assert.equal(expSections[0]?.id, 'persona_exp_and_level');
});

test('compact group prompt includes quick facts guard and stays shorter than full prompt', () => {
  assert.ok(WEIMING_QUICK_FACTS_GUARD.includes('角色管理'));
  assert.ok(WEIMING_QUICK_FACTS_GUARD.includes('申请新角色'));

  const compactGroup = buildWeimingKnowledgePrompt({
    channel: 'group',
    userQuery: '怎么创建角色？',
    compact: true,
  });
  const fullPrivate = buildWeimingKnowledgePrompt({
    channel: 'private',
    userQuery: '怎么创建角色？',
    compact: false,
  });

  assert.ok(compactGroup.includes('【群聊】'));
  assert.ok(compactGroup.includes('未明'));
  assert.ok(compactGroup.includes('申请新角色'));
  assert.ok(compactGroup.includes('上传代码文件'));
  assert.ok(compactGroup.length < fullPrivate.length);
});
