// client/src/utils/patActions.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_CUSTOM_PAT_ACTIONS,
  DEFAULT_PAT_ACTIONS,
  renderPatText,
  addCustomPatAction,
  updateCustomPatAction,
  deleteCustomPatAction,
  moveCustomPatAction,
  sanitizeCustomPatActions,
  buildAiPatPrompt,
  resolveSafePatActorName,
  type PatActionItem,
} from './patActions';

describe('patActions helpers', () => {
  it('renders preset and custom templates with actor and target placeholders', () => {
    assert.equal(
      renderPatText('{actor} 轻轻拍了拍 {target} 的头', '阿星', '未明'),
      '阿星 轻轻拍了拍 未明 的头'
    );
    assert.equal(
      renderPatText('{我} 给 {对方} 递了一颗糖', '小雾', '白昼'),
      '小雾 给 白昼 递了一颗糖'
    );
    // 无占位符时自动补全发起方与对方
    assert.equal(
      renderPatText('偷偷捏了一下', '阿星', '未明'),
      '阿星 偷偷捏了一下 未明'
    );
    assert.ok(DEFAULT_PAT_ACTIONS.length >= 8);
  });

  it('supports adding, editing, reordering, and deleting custom actions', () => {
    let items: PatActionItem[] = [];
    const r1 = addCustomPatAction(items, { icon: '🍵', name: '奉茶', pattern: '{actor} 给 {target} 斟了杯茶' }, () => 'id-1', '2026-01-01T00:00:00Z');
    assert.equal(r1.ok, true);
    if (!r1.ok) return;
    items = r1.items;

    const r2 = addCustomPatAction(items, { icon: '✨', name: '撒星光', pattern: '{actor} 朝 {target} 撒了一把星光' }, () => 'id-2', '2026-01-01T00:00:01Z');
    assert.equal(r2.ok, true);
    if (!r2.ok) return;
    items = r2.items;
    assert.deepEqual(items.map((x) => x.id), ['id-1', 'id-2']);

    // 上移第二条
    items = moveCustomPatAction(items, 'id-2', 'up');
    assert.deepEqual(items.map((x) => x.id), ['id-2', 'id-1']);
    assert.deepEqual(items.map((x) => x.sortOrder), [0, 1]);

    // 下移回到原位
    items = moveCustomPatAction(items, 'id-2', 'down');
    assert.deepEqual(items.map((x) => x.id), ['id-1', 'id-2']);

    // 编辑第一条
    const edited = updateCustomPatAction(items, 'id-1', { icon: '☕', name: '递咖啡', pattern: '{actor} 递给 {target} 一杯热拿铁' });
    assert.equal(edited.ok, true);
    if (!edited.ok) return;
    items = edited.items;
    assert.equal(items[0].name, '递咖啡');
    assert.equal(items[0].icon, '☕');

    // 删除
    items = deleteCustomPatAction(items, 'id-1');
    assert.equal(items.length, 1);
    assert.equal(items[0].id, 'id-2');
    assert.equal(items[0].sortOrder, 0);
  });

  it('enforces the hard cap of 50 custom pat actions', () => {
    let items: PatActionItem[] = [];
    for (let i = 0; i < MAX_CUSTOM_PAT_ACTIONS; i++) {
      const res = addCustomPatAction(
        items,
        { icon: '✨', name: `动作${i + 1}`, pattern: `{actor} 拍了拍 {target} 第${i + 1}次` },
        () => `id-${i}`
      );
      assert.equal(res.ok, true);
      if (res.ok) items = res.items;
    }
    assert.equal(items.length, 50);

    const overflow = addCustomPatAction(items, { icon: '🔥', name: '超上限', pattern: '{actor} 拍了拍 {target}' });
    assert.equal(overflow.ok, false);
    if (!overflow.ok) {
      assert.match(overflow.error, /50/);
    }

    // sanitize 也会截断超过 50 条的脏数据
    const sanitized = sanitizeCustomPatActions([
      ...items,
      { id: 'extra', icon: '🔥', name: '多余', pattern: '{actor} 拍了拍 {target}', sortOrder: 99 },
    ]);
    assert.equal(sanitized.length, 50);
  });

  it('validates empty and overly long names/templates', () => {
    const emptyName = addCustomPatAction([], { name: '   ', pattern: '{actor} 拍 {target}' });
    assert.equal(emptyName.ok, false);
    const emptyPattern = addCustomPatAction([], { name: '拍拍', pattern: '  ' });
    assert.equal(emptyPattern.ok, false);
    const prompt = buildAiPatPrompt({ actorName: '阿星', targetName: '未明', patText: '阿星 轻拍了拍 未明 的头' });
    assert.match(prompt, /未明/);
    assert.match(prompt, /阿星/);
  });

  it('resolveSafePatActorName never returns account username or email', () => {
    assert.equal(
      resolveSafePatActorName({
        explicitActorName: '泉安',
        personaName: '备用角色',
        blockedAccountNames: ['acct_user_01', 'acct@example.com'],
        fallback: '群成员',
      }),
      '泉安'
    );
    assert.equal(
      resolveSafePatActorName({
        explicitActorName: 'acct_user_01',
        personaName: '泉安',
        blockedAccountNames: ['acct_user_01'],
        fallback: '群成员',
      }),
      '泉安'
    );
    assert.equal(
      resolveSafePatActorName({
        explicitActorName: 'ACCT_USER_01',
        personaName: 'acct@example.com',
        blockedAccountNames: ['acct_user_01', 'acct@example.com'],
        fallback: '群成员',
      }),
      '群成员'
    );
    assert.equal(
      resolveSafePatActorName({
        explicitActorName: 'null',
        personaName: 'undefined',
        fallback: '群成员',
      }),
      '群成员'
    );
  });
});
