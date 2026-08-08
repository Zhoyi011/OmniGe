const express = require('express');
const router = express.Router();
const axios = require('axios');
const User = require('../models/User');
const Changelog = require('../models/Changelog');
const { authMiddleware } = require('../middlewares/authMiddleware');

// GitHub 配置
const GITHUB_OWNER = 'Zhoyi011';
const GITHUB_REPO = 'RP-CHATv1.0';
const GITHUB_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/commits`;
const GITHUB_TOKEN = process.env.GITHUB_TOKEN;

const getGitHubHeaders = () => {
  const headers = {
    'Accept': 'application/json',
    'User-Agent': 'RP-Chat-App'
  };
  if (GITHUB_TOKEN) {
    headers['Authorization'] = `token ${GITHUB_TOKEN}`;
  }
  return headers;
};

// 获取 commit 类型（用于显示图标与 Badge）
const getCommitType = (message = '') => {
  const msg = message.toLowerCase();
  if (msg.startsWith('feat') || msg.includes('新增') || msg.includes('功能')) return 'feat';
  if (msg.startsWith('fix') || msg.includes('修复') || msg.includes(' bug')) return 'fix';
  if (msg.startsWith('docs') || msg.includes('文档')) return 'docs';
  if (msg.startsWith('style') || msg.includes('样式') || msg.includes('界面')) return 'style';
  if (msg.startsWith('refactor') || msg.includes('重构')) return 'refactor';
  if (msg.startsWith('chore') || msg.includes('调整')) return 'chore';
  if (msg.startsWith('perf') || msg.includes('性能') || msg.includes('优化')) return 'perf';
  if (msg.startsWith('test') || msg.includes('测试')) return 'test';
  return 'other';
};

// 格式化 commit 消息（提取标题）
const formatCommitMessage = (message = '') => {
  const firstLine = message.split('\n')[0].trim();
  if (firstLine.length > 80) {
    return firstLine.substring(0, 77) + '...';
  }
  return firstLine;
};

// ==================== Discord Webhook 统一处理函数 ====================
const handleDiscordWebhook = async (req, res) => {
  try {
    const body = req.body || {};
    console.log('📢 收到 Discord 更新日志 Webhook 投递:', JSON.stringify(body).slice(0, 300));

    // 1. 如果包含 commits 数组 (GitHub -> Discord Webhook 转发)
    if (body.commits && Array.isArray(body.commits) && body.commits.length > 0) {
      let saved = 0;
      for (const c of body.commits) {
        const fullMsg = c.message || '';
        const lines = fullMsg.trim().split('\n');
        const cTitle = lines[0] || '更新说明';
        const cContent = lines.slice(1).join('\n').trim() || cTitle;
        const cSha = c.id || c.sha || `dc_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
        const cAuthor = c.author?.name || c.committer?.name || 'Developer';
        const cDate = c.timestamp ? new Date(c.timestamp) : new Date();

        // 防重落盘机制：比对 sha 或相同标题在10分钟以内
        const exists = await Changelog.findOne({
          $or: [
            { sha: cSha },
            { title: cTitle, date: { $gte: new Date(cDate.getTime() - 600000), $lte: new Date(cDate.getTime() + 600000) } }
          ]
        });

        if (!exists) {
          const commitType = getCommitType(cTitle);
          await Changelog.create({
            type: 'discord',
            sha: cSha,
            title: cTitle,
            content: cContent,
            message: fullMsg,
            formattedMessage: cTitle,
            commitType,
            author: cAuthor,
            date: cDate,
            url: c.url || ''
          });
          saved++;
        }
      }
      return res.json({ success: true, message: `成功处理 Discord Commits Webhook，落盘 ${saved} 条` });
    }

    // 2. 如果包含 embeds (Discord Bot / Embed 节点)
    let title = '';
    let content = '';
    let author = body.username || 'Discord Webhook';
    let date = new Date();
    let url = '';

    if (body.embeds && Array.isArray(body.embeds) && body.embeds.length > 0) {
      const embed = body.embeds[0];
      title = embed.title || embed.author?.name || (embed.description ? embed.description.split('\n')[0] : '更新日志');
      content = embed.description || (embed.fields ? embed.fields.map(f => `${f.name}: ${f.value}`).join('\n') : title);
      if (embed.timestamp) date = new Date(embed.timestamp);
      if (embed.author?.name) author = embed.author.name;
      if (embed.url) url = embed.url;
    } 
    // 3. 普通文本 content
    else if (body.content) {
      const lines = body.content.trim().split('\n');
      title = lines[0] || '更新日志';
      content = lines.slice(1).join('\n').trim() || title;
    }
    // 4. 标准 JSON (title/message + content)
    else if (body.title || body.message) {
      const rawMsg = body.title || body.message;
      const lines = rawMsg.trim().split('\n');
      title = lines[0];
      content = body.content || lines.slice(1).join('\n').trim() || title;
      if (body.author) author = body.author;
    } else {
      return res.status(400).json({ error: '无效的 Discord Webhook 载荷格式' });
    }

    const sha = body.id || body.sha || `dc_${Date.now()}_${Buffer.from(title.slice(0, 15)).toString('hex')}`;

    // 防重落盘校验
    const exists = await Changelog.findOne({
      $or: [
        { sha: sha },
        { title: title, date: { $gte: new Date(date.getTime() - 600000), $lte: new Date(date.getTime() + 600000) } }
      ]
    });

    if (exists) {
      return res.json({ success: true, message: '该更新日志已存在，跳过落盘' });
    }

    const commitType = getCommitType(title);
    const newEntry = await Changelog.create({
      type: 'discord',
      sha,
      title: title.trim(),
      content: content.trim(),
      message: `${title}\n${content}`,
      formattedMessage: title.trim(),
      commitType,
      author,
      date,
      url
    });

    return res.json({
      success: true,
      message: 'Discord 更新日志解析并存入成功',
      entry: newEntry
    });
  } catch (error) {
    console.error('❌ 处理 Discord Webhook 异常:', error);
    return res.status(500).json({ error: 'Webhook 处理失败' });
  }
};

// ==================== 路由配置 ====================

// 1. 获取更新日志 (不再进行频繁的 GitHub API 轮询，直接读取 DB)
router.get('/', async (req, res) => {
  try {
    const entries = await Changelog.find()
      .sort({ date: -1 })
      .limit(200);

    res.json({ success: true, entries });
  } catch (error) {
    console.error('获取更新日志失败:', error);
    res.status(500).json({ error: '获取失败' });
  }
});

// 2. Discord Webhook 接收端点
router.post('/discord-changelog', handleDiscordWebhook);
router.post('/webhook', handleDiscordWebhook);
router.post('/', handleDiscordWebhook); // 当挂载在 /api/webhooks/discord-changelog 时触发

// 3. 手动添加更新日志 (管理员)
router.post('/manual', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (user.role !== 'owner' && user.role !== 'admin') {
      return res.status(403).json({ error: '需要管理员权限' });
    }

    const { title, content } = req.body;
    if (!title || !content) {
      return res.status(400).json({ error: '请填写标题和内容' });
    }

    const newEntry = await Changelog.create({
      type: 'manual',
      title: title.trim(),
      content: content.trim(),
      formattedMessage: title.trim(),
      date: new Date(),
      author: user.username,
      commitType: getCommitType(title)
    });

    res.json({ message: '添加成功', entry: newEntry });
  } catch (error) {
    console.error('添加手动更新失败:', error);
    res.status(500).json({ error: '添加失败' });
  }
});

// 4. 删除更新日志 (管理员)
router.delete('/manual/:id', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (user.role !== 'owner' && user.role !== 'admin') {
      return res.status(403).json({ error: '需要管理员权限' });
    }

    const entry = await Changelog.findById(req.params.id);
    if (!entry) {
      return res.status(404).json({ error: '条目不存在' });
    }

    await Changelog.deleteOne({ _id: req.params.id });
    res.json({ message: '删除成功' });
  } catch (error) {
    console.error('删除更新失败:', error);
    res.status(500).json({ error: '删除失败' });
  }
});

// 5. 管理员手动触发 GitHub 应急同步
router.post('/sync-github', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (user.role !== 'owner' && user.role !== 'admin') {
      return res.status(403).json({ error: '需要管理员权限' });
    }

    const response = await axios.get(GITHUB_API, {
      params: { per_page: 30 },
      headers: getGitHubHeaders(),
      timeout: 10000
    });

    let savedCount = 0;
    for (const commit of response.data) {
      const exists = await Changelog.findOne({ sha: commit.sha });
      if (!exists) {
        const cTitle = formatCommitMessage(commit.commit.message);
        await Changelog.create({
          type: 'auto',
          sha: commit.sha,
          title: cTitle,
          content: commit.commit.message,
          message: commit.commit.message,
          formattedMessage: cTitle,
          commitType: getCommitType(cTitle),
          date: commit.commit.author.date,
          author: commit.commit.author.name,
          url: commit.html_url
        });
        savedCount++;
      }
    }

    res.json({ message: `同步完成，新增 ${savedCount} 条记录`, count: savedCount });
  } catch (error) {
    console.error('同步 GitHub 失败:', error.message);
    res.status(500).json({ error: '同步 GitHub 失败: ' + error.message });
  }
});

module.exports = router;
