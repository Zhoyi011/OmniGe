// client/src/utils/changelogPrivacy.test.ts
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildFallbackChangelogEntry,
  isSafeCommunityUrl,
  normalizeChangelogCategory,
  sanitizePublicChangelogRow,
  sanitizeVersionLabel,
  stripSensitiveRepoInfo,
} from './changelogPrivacy.ts';

describe('changelogPrivacy - sensitive info stripping', () => {
  it('removes github urls, commit sha, emails, ssh remotes, and markdown repo links', () => {
    const raw =
      '修复问题 [查看提交](https://github.com/myorg/myrepo/commit/abcdef1234567890) ' +
      'https://github.com/myorg/myrepo/pull/42 commit 1234abcd5678 ' +
      'git@github.com:myorg/myrepo.git Co-authored-by: Dev <dev@example.com>';
    const cleaned = stripSensitiveRepoInfo(raw);
    assert.ok(!/github\.com/i.test(cleaned));
    assert.ok(!/abcdef1234567890/i.test(cleaned));
    assert.ok(!/1234abcd5678/i.test(cleaned));
    assert.ok(!/dev@example\.com/i.test(cleaned));
    assert.ok(!/co-authored-by/i.test(cleaned));
    assert.ok(cleaned.includes('修复问题'));
    assert.ok(cleaned.includes('查看提交'));
  });

  it('rejects commit hashes masquerading as versions', () => {
    assert.equal(sanitizeVersionLabel('a1b2c3d4e5f6'), undefined);
    assert.equal(sanitizeVersionLabel('v2.4.0'), 'v2.4.0');
  });
});

describe('changelogPrivacy - fallback formatter and category normalization', () => {
  it('formats commits into clean Chinese-ready bullets without exposing repo metadata', () => {
    const draft = buildFallbackChangelogEntry([
      'feat(chat): 新增群聊匿名历史补位 https://github.com/foo/bar/commit/11223344',
      'Merge branch main',
      'fix: 修复播放器缩小后画面黑屏 commit deadbeef',
      'feat(chat): 新增群聊匿名历史补位',
    ]);
    assert.equal(draft.category, 'feat');
    assert.equal(draft.bullets.length, 2);
    assert.ok(!draft.content.includes('github.com'));
    assert.ok(!draft.content.includes('deadbeef'));
  });

  it('normalizes legacy and Chinese categories consistently', () => {
    assert.equal(normalizeChangelogCategory('refactor'), 'improve');
    assert.equal(normalizeChangelogCategory('新功能'), 'feat');
    assert.equal(normalizeChangelogCategory('hotfix'), 'fix');
    assert.equal(normalizeChangelogCategory('notice'), 'manual');
  });
});

describe('changelogPrivacy - public row sanitization and community url check', () => {
  it('strips sha, url, and author from legacy database rows', () => {
    const entry = sanitizePublicChangelogRow({
      id: 'row-1',
      type: 'commit',
      title: '优化语音房体验 https://github.com/org/private/commit/1234567',
      content: '优化切换体验\n修复卡顿 dev@company.com',
      commit_type: 'perf',
      sha: '1234567890abcdef',
      author: 'secret-dev',
      url: 'https://github.com/org/private/commit/1234567',
      created_at: '2026-12-21T00:00:00Z',
    });

    assert.equal('sha' in entry, false);
    assert.equal('author' in entry, false);
    assert.equal('url' in entry, false);
    assert.ok(!entry.title.includes('github.com'));
    assert.ok(!entry.content.includes('dev@company.com'));
    assert.equal(entry.category, 'perf');
    assert.equal(entry.bullets.length, 2);
  });

  it('validates Discord community URLs strictly', () => {
    assert.equal(isSafeCommunityUrl('https://discord.gg/zfr4hNQdtN'), true);
    assert.equal(isSafeCommunityUrl('https://github.com/org/repo'), false);
    assert.equal(isSafeCommunityUrl('javascript:alert(1)'), false);
  });
});
