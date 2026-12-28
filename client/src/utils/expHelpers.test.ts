import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAILY_CHAT_EXP_LIMIT,
  DAILY_CHECKIN_EXP,
  CHAT_MESSAGES_PER_EXP,
  EXP_SOURCE_RULES,
  buildChatMessageEventKey,
  buildCheckinEventKey,
  computeChatMessagesUntilNextExp,
  expNeededForLevel,
  getExpDateKey,
  getPersonaExpProgress,
  isEligibleChatMessageForExp,
  normalizeLevelAndExp,
  settlePersonaExpPure,
} from './expHelpers';

test('expNeededForLevel follows consistent progressive curve', () => {
  assert.equal(expNeededForLevel(1), 50);
  assert.equal(expNeededForLevel(2), 75);
  assert.equal(expNeededForLevel(3), 100);
  assert.equal(expNeededForLevel(0), 50);
  assert.equal(expNeededForLevel(-5), 50);
});

test('normalizeLevelAndExp handles level carry-over, custom titles, and max level cap', () => {
  const lvUp = normalizeLevelAndExp(1, 60, '初入星海');
  assert.equal(lvUp.level, 2);
  assert.equal(lvUp.exp, 10);
  assert.equal(lvUp.expNeeded, 75);
  assert.equal(lvUp.totalExp, 60);

  const multiUp = normalizeLevelAndExp(1, 25 + 50 + 75 + 100, '初入星海');
  assert.equal(multiUp.level, 4);
  assert.equal(multiUp.exp, 25);

  const customTitle = normalizeLevelAndExp(10, 5, '星辰旅人·专属');
  assert.equal(customTitle.title, '星辰旅人·专属');

  const upgradedDefaultTitle = normalizeLevelAndExp(5, 0, '初入星海');
  assert.equal(upgradedDefaultTitle.title, '海风旅人');

  const progress = getPersonaExpProgress({ level: 2, exp: 37 });
  assert.equal(progress.progressText, '37 / 75');
  assert.ok(progress.progressPercent > 49 && progress.progressPercent < 50);
});

test('chat exp awards 1 XP per 5 valid messages up to 10 XP daily per persona', () => {
  const processed = new Set<string>();
  const day = new Date('2026-12-28T04:00:00Z'); // Asia/Shanghai: 2026-12-28 12:00
  let level = 1;
  let exp = 0;
  let daily = null;
  let totalGranted = 0;

  for (let i = 1; i <= 60; i += 1) {
    const res = settlePersonaExpPure({
      personaId: 'persona-a',
      level,
      exp,
      daily,
      processedEventKeys: processed,
      source: i % 2 === 0 ? 'chat_dm' : 'chat_group',
      eventKey: buildChatMessageEventKey(`m-${i}`),
      now: day,
    });
    level = res.level;
    exp = res.exp;
    daily = res;
    totalGranted += res.expDelta;

    if (i < 5) {
      assert.equal(res.expDelta, 0);
      assert.equal(res.chatMessagesUntilNextExp, 5 - i);
    }
    if (i === 5) {
      assert.equal(res.expDelta, 1);
      assert.equal(res.chatExpGained, 1);
      assert.equal(res.chatMessagesUntilNextExp, CHAT_MESSAGES_PER_EXP);
    }
    if (i === 50) {
      assert.equal(res.expDelta, 1);
      assert.equal(res.chatExpGained, DAILY_CHAT_EXP_LIMIT);
      assert.equal(res.capReached, true);
    }
    if (i > 50) {
      assert.equal(res.expDelta, 0);
      assert.equal(res.reason, 'daily_cap_reached');
    }
  }

  assert.equal(totalGranted, DAILY_CHAT_EXP_LIMIT);
  assert.equal(daily?.chatMessageCount, 60);
  assert.equal(daily?.chatExpGained, 10);
});

test('chat exp deduplicates repeated event keys and isolates personas and dates', () => {
  const processed = new Set<string>();
  const day1 = new Date('2026-12-28T04:00:00Z');
  const day2 = new Date('2026-12-29T04:00:00Z');

  // 角色 A 发送同一条消息两次，仅计数 1 次
  const first = settlePersonaExpPure({
    personaId: 'persona-a',
    level: 1,
    exp: 0,
    daily: null,
    processedEventKeys: processed,
    source: 'chat_group',
    eventKey: buildChatMessageEventKey('dup-1'),
    now: day1,
  });
  const dup = settlePersonaExpPure({
    personaId: 'persona-a',
    level: first.level,
    exp: first.exp,
    daily: first,
    processedEventKeys: processed,
    source: 'chat_group',
    eventKey: buildChatMessageEventKey('dup-1'),
    now: day1,
  });
  assert.equal(dup.duplicate, true);
  assert.equal(dup.chatMessageCount, 1);

  // 角色 B 独立计算，不受角色 A 影响
  const personaB = settlePersonaExpPure({
    personaId: 'persona-b',
    level: 1,
    exp: 0,
    daily: null,
    processedEventKeys: processed,
    source: 'chat_group',
    eventKey: buildChatMessageEventKey('b-1'),
    now: day1,
  });
  assert.equal(personaB.chatMessageCount, 1);
  assert.equal(personaB.chatExpGained, 0);

  // 跨自然日后，角色 A 每日计数与经验上限自动重置
  const nextDay = settlePersonaExpPure({
    personaId: 'persona-a',
    level: dup.level,
    exp: dup.exp,
    daily: dup,
    processedEventKeys: processed,
    source: 'chat_group',
    eventKey: buildChatMessageEventKey('day2-1'),
    now: day2,
  });
  assert.equal(nextDay.statDate, getExpDateKey(day2));
  assert.equal(nextDay.chatMessageCount, 1);
  assert.equal(nextDay.chatExpGained, 0);
  assert.equal(nextDay.checkedIn, false);
});

test('daily checkin grants 5 XP once per persona per day and supports level-up', () => {
  const processed = new Set<string>();
  const day1 = new Date('2026-12-28T04:00:00Z');
  const day1Key = buildCheckinEventKey(getExpDateKey(day1));

  const res1 = settlePersonaExpPure({
    personaId: 'persona-a',
    level: 1,
    exp: 48,
    daily: null,
    processedEventKeys: processed,
    source: 'daily_checkin',
    eventKey: day1Key,
    now: day1,
  });
  assert.equal(res1.expDelta, DAILY_CHECKIN_EXP);
  assert.equal(res1.checkedIn, true);
  assert.equal(res1.leveledUp, true);
  assert.equal(res1.level, 2);
  assert.equal(res1.exp, 3);

  // 同日重复签到被拦截
  const resDup = settlePersonaExpPure({
    personaId: 'persona-a',
    level: res1.level,
    exp: res1.exp,
    daily: res1,
    processedEventKeys: processed,
    source: 'daily_checkin',
    eventKey: day1Key,
    now: day1,
  });
  assert.equal(resDup.expDelta, 0);
  assert.equal(resDup.duplicate, true);

  // 不同角色 B 同日可独立签到
  const resB = settlePersonaExpPure({
    personaId: 'persona-b',
    level: 1,
    exp: 0,
    daily: null,
    processedEventKeys: processed,
    source: 'daily_checkin',
    eventKey: day1Key,
    now: day1,
  });
  assert.equal(resB.expDelta, DAILY_CHECKIN_EXP);
  assert.equal(resB.checkedIn, true);
});

test('reserved extension sources are disabled by default and failed/temp messages are excluded', () => {
  assert.equal(EXP_SOURCE_RULES.post.enabled, false);
  assert.equal(EXP_SOURCE_RULES.voice_room.enabled, false);
  assert.equal(EXP_SOURCE_RULES.music_pavilion.enabled, false);
  assert.equal(EXP_SOURCE_RULES.gift.enabled, false);

  const disabledRes = settlePersonaExpPure({
    personaId: 'persona-a',
    level: 1,
    exp: 10,
    daily: null,
    processedEventKeys: new Set<string>(),
    source: 'post',
    eventKey: 'post:1',
  });
  assert.equal(disabledRes.expDelta, 0);
  assert.equal(disabledRes.reason, 'source_disabled');

  assert.equal(isEligibleChatMessageForExp({ personaId: '', messageId: '123' }), false);
  assert.equal(isEligibleChatMessageForExp({ personaId: 'p1', messageId: '' }), false);
  assert.equal(isEligibleChatMessageForExp({ personaId: 'p1', messageId: 'temp:abc' }), false);
  assert.equal(isEligibleChatMessageForExp({ personaId: 'p1', messageId: '123', failed: true }), false);
  assert.equal(isEligibleChatMessageForExp({ personaId: 'p1', messageId: '123', isRecalled: true }), false);
  assert.equal(isEligibleChatMessageForExp({ personaId: 'p1', messageId: '123' }), true);

  assert.equal(computeChatMessagesUntilNextExp(0, 0), 5);
  assert.equal(computeChatMessagesUntilNextExp(3, 0), 2);
  assert.equal(computeChatMessagesUntilNextExp(50, 10), 0);
});
