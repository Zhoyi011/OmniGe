// server/src/services/lyricsService.js
const axios = require('axios');
const { GoogleGenerativeAI } = require('@google/generative-ai');

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '');

// ========== 歌词专用模型池 ==========
const LYRIC_MODELS = {
  primary: 'gemini-3.1-flash-lite',
  fallback1: 'gemini-2.5-flash-lite',
  fallback2: 'gemini-2.0-flash',
};

const MAX_RETRIES = 2;
const RETRY_DELAY = 1000;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 带模型降级的 Gemini 调用
 */
async function callGeminiWithFallback(prompt, modelIndex = 0, retryCount = 0) {
  const modelList = [LYRIC_MODELS.primary, LYRIC_MODELS.fallback1, LYRIC_MODELS.fallback2];
  const currentModel = modelList[modelIndex];

  if (!currentModel) {
    throw new Error('所有模型都不可用');
  }

  try {
    const model = genAI.getGenerativeModel({ model: currentModel });
    const result = await model.generateContent(prompt);
    return result;
  } catch (error) {
    const isRateLimit =
      error.message?.includes('429') ||
      error.message?.includes('quota') ||
      error.message?.includes('RPM');

    if (isRateLimit && retryCount < MAX_RETRIES) {
      console.log(`⏳ 模型 ${currentModel} 限流，${RETRY_DELAY}ms 后重试 (${retryCount + 1}/${MAX_RETRIES})`);
      await delay(RETRY_DELAY * (retryCount + 1));
      return callGeminiWithFallback(prompt, modelIndex, retryCount + 1);
    }

    if (modelIndex < modelList.length - 1) {
      console.log(`🔄 切换到备用模型: ${modelList[modelIndex + 1]}`);
      await delay(500);
      return callGeminiWithFallback(prompt, modelIndex + 1, 0);
    }

    throw error;
  }
}

/**
 * 本地规则清洗歌曲信息
 */
function cleanSongInfoLocally(originalTitle, originalArtist) {
  let cleaned = originalTitle;

  cleaned = cleaned.replace(/^.*?[-–—]\s*/, '');
  cleaned = cleaned.replace(/\([^)]*\)/g, '');
  cleaned = cleaned.replace(/\[[^\]]*\]/g, '');
  cleaned = cleaned.replace(/【[^】]*】/g, '');
  cleaned = cleaned.replace(/（[^）]*）/g, '');
  cleaned = cleaned.replace(/\s+(official|live|cover|remix|instrumental|acoustic|sped\s+up|slowed\s+down|HD|4K)/i, '');
  cleaned = cleaned.replace(/\s+(feat\.|ft\.|featuring|with)\s+\S+$/i, '');
  cleaned = cleaned.replace(/\s+/g, ' ').trim();

  if (!cleaned || cleaned.length === 0) {
    const chineseMatch = originalTitle.match(/[\u4e00-\u9fff]+/g);
    if (chineseMatch) cleaned = chineseMatch.join('');
  }

  console.log(`🔧 [Local] 本地清洗: "${originalTitle}" -> "${cleaned || originalTitle}"`);
  return { title: cleaned || originalTitle, artist: originalArtist };
}

/**
 * 使用 Gemini 智能清洗歌曲信息
 */
async function cleanSongInfoWithGemini(originalTitle, originalArtist) {
  if (!process.env.GEMINI_API_KEY) {
    console.warn('⚠️ GEMINI_API_KEY not set, using local cleaning.');
    return cleanSongInfoLocally(originalTitle, originalArtist);
  }

  const prompt = `
你是一个音乐信息处理专家。你的任务是从可能包含杂音的标题中，提取出**最纯净的歌曲名和歌手名**。

**输入信息：**
- 原始标题: "${originalTitle}"
- 原始歌手: "${originalArtist}"

**清洗规则：**
1. 移除括号内容：(official video)、【4K】、[live] 等
2. 移除合作歌手：feat., ft., with, & 及后面的名字
3. 移除歌手前缀：如果标题以歌手名+连字符开头（如 "Gareth.T - 玻璃"），只保留歌曲名
4. 移除版本标识：live, cover, remix, instrumental, acoustic, sped up, slowed down, HD, 4K

**输出格式 (只输出 JSON)：**
{"cleanTitle": "清洗后的歌曲名", "cleanArtist": "清洗后的歌手名"}
`;

  try {
    const result = await callGeminiWithFallback(prompt);
    const responseText = result.response.text();
    const jsonMatch = responseText.match(/\{[\s\S]*\}/);

    if (jsonMatch) {
      const cleaned = JSON.parse(jsonMatch[0]);
      console.log(`✨ [Gemini] 清洗成功: "${originalTitle}" -> "${cleaned.cleanTitle}"`);
      return { title: cleaned.cleanTitle, artist: cleaned.cleanArtist };
    }
    throw new Error('Invalid JSON response');
  } catch (error) {
    console.error('❌ Gemini 清洗失败:', error.message);
    return cleanSongInfoLocally(originalTitle, originalArtist);
  }
}

/**
 * 从 LRCLIB 获取歌词
 */
async function fetchFromLRCLIB(trackName, artistName, duration) {
  const url = `https://lrclib.net/api/get?track_name=${encodeURIComponent(trackName)}&artist_name=${encodeURIComponent(artistName)}&duration=${duration}`;
  console.log(`🔍 [LRCLIB] Trying: ${url}`);
  try {
    const response = await axios.get(url, { timeout: 8000 });
    if (response.status === 200 && response.data) {
      return response.data;
    }
  } catch (error) {
    if (error.response?.status === 404) return null;
    console.error(`❌ [LRCLIB] Request failed:`, error.message);
  }
  return null;
}

/**
 * 获取歌词的主服务逻辑
 */
async function getLyrics({ title, artist, durationSeconds }) {
  let duration = durationSeconds ? Math.floor(durationSeconds) : 180;
  if (duration < 1 || duration > 3600) duration = 180;

  // 1. 尝试原始标题/歌手匹配
  let lyricsData = await fetchFromLRCLIB(title, artist, duration);
  if (lyricsData) {
    return { success: true, synced: lyricsData.syncedLyrics, plain: lyricsData.plainLyrics };
  }

  // 2. 智能 AI 清洗后匹配
  console.log(`🤖 [Gemini] 原始信息未找到，启动智能清洗...`);
  const cleaned = await cleanSongInfoWithGemini(title, artist);
  if (cleaned.title !== title || cleaned.artist !== artist) {
    lyricsData = await fetchFromLRCLIB(cleaned.title, cleaned.artist, duration);
    if (lyricsData) {
      return { success: true, synced: lyricsData.syncedLyrics, plain: lyricsData.plainLyrics };
    }
  }

  // 3. 激进正则清洗后匹配
  const aggressiveTitle = title.replace(/[^\w\u4e00-\u9fff]/g, '').substring(0, 30);
  if (aggressiveTitle && aggressiveTitle !== cleaned.title) {
    lyricsData = await fetchFromLRCLIB(aggressiveTitle, cleaned.artist, duration);
    if (lyricsData) {
      return { success: true, synced: lyricsData.syncedLyrics, plain: lyricsData.plainLyrics };
    }
  }

  console.log(`❌ [Lyrics] 最终未找到歌词: ${title} - ${artist}`);
  return { success: false, error: 'Lyrics not found' };
}

/**
 * 多源/关键词/歌词片段搜索歌词列表
 */
async function searchLyrics(query) {
  if (!query || typeof query !== 'string' || !query.trim()) {
    return { success: true, results: [] };
  }
  const cleanQuery = query.trim();
  console.log(`🔍 [LyricsService] Searching lyrics for query: "${cleanQuery}"`);

  try {
    const url = `https://lrclib.net/api/search?q=${encodeURIComponent(cleanQuery)}`;
    const response = await axios.get(url, { timeout: 8000 });
    
    if (response.status === 200 && Array.isArray(response.data)) {
      const results = response.data.slice(0, 15).map(item => ({
        id: item.id || `${item.trackName}-${item.artistName}`,
        trackName: item.trackName || '未知歌曲',
        artistName: item.artistName || '未知歌手',
        albumName: item.albumName || '',
        duration: item.duration || 0,
        plainLyrics: item.plainLyrics || '',
        syncedLyrics: item.syncedLyrics || ''
      }));

      if (results.length > 0) {
        return { success: true, results };
      }
    }
  } catch (error) {
    console.warn(`⚠️ [LRCLIB Search] 接口搜索异常: ${error.message}`);
  }

  // 兜底：若直接搜索为空或网络波动，且配置了 Gemini，使用 Gemini 提取歌曲并生成带有流行歌词语录的检索
  if (process.env.GEMINI_API_KEY) {
    try {
      const prompt = `你是一个乐理与歌词专家。用户输入了一个歌词片段、歌名或关键词: "${cleanQuery}"。
请检索并给出符合该关键词的著名歌曲与歌词片段。
请以 JSON 格式输出，格式为：
[
  {
    "trackName": "歌曲名称",
    "artistName": "歌手/乐队",
    "plainLyrics": "主要经典歌词片段，包含前两句和高潮句"
  }
]
直接输出 JSON 数组，无需多余文本。`;

      const result = await callGeminiWithFallback(prompt);
      const text = result.response.text();
      const match = text.match(/\[[\s\S]*\]/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        const results = parsed.map((item, idx) => ({
          id: `ai-${idx}-${Date.now()}`,
          trackName: item.trackName,
          artistName: item.artistName,
          albumName: '精选歌词',
          duration: 180,
          plainLyrics: item.plainLyrics,
          syncedLyrics: ''
        }));
        return { success: true, results };
      }
    } catch (aiErr) {
      console.error('❌ AI 歌词搜索兜底失败:', aiErr.message);
    }
  }

  return { success: true, results: [] };
}

module.exports = {
  cleanSongInfoWithGemini,
  cleanSongInfoLocally,
  fetchFromLRCLIB,
  getLyrics,
  searchLyrics,
};
