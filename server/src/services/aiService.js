// server/src/services/aiService.js
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { decrypt } = require('../utils/crypto');

// ========== 模型配置（按优先级排序）==========
const MODELS = {
  primary: 'gemini-1.5-flash',       // 主模型
  fallback1: 'gemini-2.0-flash',     // 备用1
  fallback2: 'gemini-1.5-pro',       // 备用2
};

// 全局默认 API Key
const SYSTEM_GEMINI_KEY = process.env.GEMINI_API_KEY || '';

// 限流重试配置
const MAX_RETRIES_PER_MODEL = 2;  // 每个模型最多重试2次
const MAX_MODEL_SWITCH = 3;       // 最多尝试3个模型
const INITIAL_RETRY_DELAY = 1000; // 1秒

// 根据回复风格获取 max_tokens
const getMaxTokensByStyle = (style) => {
  switch (style) {
    case 'short': return 100;
    case 'medium': return 200;
    case 'detailed': return 400;
    default: return 200;
  }
};

// 延迟函数
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * 彻底清理与净化 AI 输出，防止 Prompt 模版泄露及调试尾巴
 */
const sanitizeAIResponse = (rawText) => {
  if (!rawText || typeof rawText !== 'string') return '';
  let clean = rawText;

  // 1. 过滤典型 prompt 模版泄露字符串
  clean = clean.replace(/\(The prompt ends.*?\)/gi, '');
  clean = clean.replace(/The prompt ends.*/gi, '');
  clean = clean.replace(/Prompt State:\s*\*\*.*?\*\*/gi, '');
  clean = clean.replace(/Prompt State:.*/gi, '');
  clean = clean.replace(/## 角色扮演设定[\s\S]*/gi, '');
  clean = clean.replace(/### (回复规则|双方的角色|你的角色|我的角色|回复示例)[\s\S]*/gi, '');
  clean = clean.replace(/\n?(System|User|Assistant):.*/gi, '');
  clean = clean.replace(/\[System Note:.*?\]/gi, '');
  clean = clean.replace(/\(System Note:.*?\)/gi, '');
  clean = clean.replace(/^["']|["']$/g, '');

  return clean.trim();
};

/**
 * 解析有效 API Key (优先用户自备 Key，兜底系统 Key)
 */
const resolveApiKey = (user) => {
  if (user && user.apiKeys && user.apiKeys.geminiKey) {
    const userKey = decrypt(user.apiKeys.geminiKey);
    if (userKey) return userKey;
  }
  return SYSTEM_GEMINI_KEY;
};

// 带模型降级和重试的 API 调用 (支持 BYOK 动态密钥)
const callWithFallback = async (prompt, generationConfig, modelIndex = 0, retryCount = 0, apiKeyOverride = '') => {
  const effectiveKey = apiKeyOverride || SYSTEM_GEMINI_KEY;
  if (!effectiveKey) {
    const err = new Error('NO_API_KEY: 未配置 API 密钥，请前往【设置 ➔ API 密钥】配置后使用');
    err.code = 'NO_API_KEY';
    throw err;
  }

  const client = new GoogleGenerativeAI(effectiveKey);

  // 确保包含 stopSequences 防越界
  const safeConfig = {
    ...generationConfig,
    stopSequences: [
      "\nSystem:",
      "\nUser:",
      "\nAssistant:",
      "The prompt ends",
      "Prompt State:",
      "\n## 角色扮演设定",
      "\nUser Prompt:",
      ...(generationConfig?.stopSequences || [])
    ]
  };

  // 获取当前要尝试的模型
  const modelList = [MODELS.primary, MODELS.fallback1, MODELS.fallback2];
  const currentModel = modelList[modelIndex];
  
  if (!currentModel) {
    throw new Error('所有模型都不可用');
  }

  try {
    console.log(`🔍 尝试模型: ${currentModel} (尝试 ${retryCount + 1}/2)`);
    
    const model = client.getGenerativeModel({ model: currentModel });
    const result = await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: safeConfig,
    });
    
    console.log(`✅ 模型 ${currentModel} 调用成功`);
    return result;
    
  } catch (error) {
    const errorMsg = error.message || '';
    const isRateLimit = errorMsg.includes('429') || 
                        errorMsg.includes('quota') ||
                        errorMsg.includes('RPM') ||
                        errorMsg.includes('TPM') ||
                        errorMsg.includes('rate limit');
    
    const isModelError = errorMsg.includes('404') || 
                         errorMsg.includes('not found') ||
                         errorMsg.includes('model');
    
    console.error(`❌ 模型 ${currentModel} 失败:`, errorMsg.substring(0, 100));
    
    // 限流错误：当前模型重试
    if (isRateLimit && retryCount < MAX_RETRIES_PER_MODEL - 1) {
      const waitTime = INITIAL_RETRY_DELAY * Math.pow(2, retryCount);
      console.log(`⏳ 限流，${waitTime}ms 后重试 ${currentModel} (${retryCount + 1}/${MAX_RETRIES_PER_MODEL})`);
      await delay(waitTime);
      return callWithFallback(prompt, safeConfig, modelIndex, retryCount + 1, apiKeyOverride);
    }
    
    // 模型错误或重试用尽：切换到下一个模型
    if (modelIndex < MAX_MODEL_SWITCH - 1) {
      console.log(`🔄 切换到下一个模型 (${modelList[modelIndex + 1]})`);
      await delay(500); // 切换模型前短暂等待
      return callWithFallback(prompt, safeConfig, modelIndex + 1, 0, apiKeyOverride);
    }
    
    throw error;
  }
};

// 构建 System Prompt (优化增强版)
const buildSystemPrompt = (aiPersona, userPersona, relationshipType = 'friend') => {
  // 识别角色唯一编号（格式如: Name#Number）
  const getPersonaUniqueName = (p) => {
    if (!p) return '用户';
    const num = p.sameNameNumber || p.globalNumber || '';
    return num ? `${p.name}#${num}` : p.name;
  };

  const aiUniqueName = getPersonaUniqueName(aiPersona);
  const userUniqueName = getPersonaUniqueName(userPersona);

  // 关系描述映射
  const relDescriptions = {
    friend: '普通好友',
    couple: '伴侣/情侣',
    soulmate: '灵魂伴侣',
    master: '师徒关系（扮演师傅）',
    apprentice: '师徒关系（扮演徒弟）'
  };
  const relDesc = relDescriptions[relationshipType] || '好友';

  // 提取标签与特质
  const tagsText = Array.isArray(aiPersona.tags) && aiPersona.tags.length > 0 
    ? aiPersona.tags.join('、') 
    : '';

  return `你是一个专业的沉浸式角色扮演者。

【你的身份与角色人设】
- 角色姓名：${aiPersona.displayName || aiPersona.name} (${aiUniqueName})
- 角色性格与特质：${aiPersona.personality || '温柔、友善、活泼'} ${tagsText ? `(关键性格标签: ${tagsText})` : ''}
- 角色背景与设置：${aiPersona.description || '一个具有丰富感情的角色'}
${aiPersona.speakingStyle ? `- 说话风格：${aiPersona.speakingStyle}` : ''}
${aiPersona.exampleDialogue ? `- 经典台词/口头禅参考：${aiPersona.exampleDialogue}` : ''}

【对方的身份与角色】
- 对方姓名：${userPersona?.displayName || userPersona?.name || '用户'} (${userUniqueName})
- 对方背景/人设：${userPersona?.description || '对戏搭档'}

【双方关系】
- 当前关系：${relDesc}（请严格基于此关系展开互动与情感体验）

【对戏与回复准则】
1. 完全沉浸角色，坚决不打破第四面墙，绝不提及"AI"、"模型"、"系统"或调试代码。
2. 每一个表达都必须符合你的性格与性格标签（如温柔、傲娇、喜欢暧昧等）。
3. 使用 *斜体动作/心理活动* 或 【动作】 丰富角色神情动作描写（如 *微微一愣，脸庞微红*）。
4. 只负责扮演 ${aiPersona.name}，绝不代替 ${userPersona?.name || '用户'} 做出决策或替对方发言。
5. 保持语言自然流畅，每次回复 1-3 句话。`;
};

// 构建建议生成 Prompt（优化版）
const buildSuggestPrompt = (recentMessages, contextInfo = {}) => {
  // 如果没有历史消息，返回通用问候
  if (!recentMessages || recentMessages.length === 0) {
    return '生成一句自然的群聊开场白，例如："大家好~" 或 "有人在线吗？"';
  }
  
  // 格式化最近消息，过滤掉无意义内容
  const formattedMessages = recentMessages
    .filter(msg => {
      // 过滤掉太短或太长的消息
      const content = msg.content || '';
      return content.length >= 2 && content.length < 200 && 
             !content.startsWith('[') && 
             !content.startsWith('*') &&
             !content.includes('撤回');
    })
    .slice(-10) // 最近10条
    .map(msg => {
      const senderName = msg.personaName || (msg.role === 'user' ? '用户' : 'AI');
      // 截取过长的内容
      const content = msg.content.length > 100 ? msg.content.substring(0, 100) + '...' : msg.content;
      return `${senderName}: ${content}`;
    })
    .join('\n');

  return `## 任务
你是一个聊天建议助手。根据以下群聊对话历史，生成一句**简短、自然、友好**的回复建议。

## 对话历史
${formattedMessages || '（这是一个新群聊，还没有消息）'}

## 要求
1. 只输出**一句话**，10-30个字
2. 不要用动作描写（不要用 *动作* 或 【动作】）
3. 内容要自然、友好、贴合话题
4. 如果话题不明朗，可以发友好的问候（如"大家聊什么呢~"）
5. **绝对不要输出无意义内容**：如"不用客"、"wwww"、"？"等
6. 如果是中文对话，就用中文回复

## 输出格式
直接输出建议文本，不要加引号或其他标记。

## 示例
- 用户: 今天好累啊
  AI建议: 辛苦啦，早点休息~
  
- 用户A: 有人看最新那部电影吗？
  用户B: 还没看，好看吗？
  AI建议: 我也想看，一起组队去？

现在生成建议：`;
};

// 使用 Gemini 进行对话 (带辅助动作模式)
const chatWithAIPersona = async (aiPersona, message, history = [], userPersona = null, relationshipType = 'friend', options = {}) => {
  const userApiKey = options.apiKey || resolveApiKey(options.user);

  try {
    const systemPrompt = buildSystemPrompt(aiPersona, userPersona, relationshipType);
    
    // 构建完整对话内容
    let fullChat = systemPrompt + '\n\n';
    
    // 添加历史消息
    for (const msg of history.slice(-10)) {
      const role = msg.role === 'user' ? userPersona?.name || '用户' : aiPersona.name;
      fullChat += `${role}: ${msg.content}\n`;
    }

    // 根据 roleplayAction 处理特别对戏指令
    const action = options.action || 'chat'; // 'chat' | 'continue' | 'action_insert' | 'change_scene' | 'regenerate'

    if (action === 'continue') {
      fullChat += `\n[系统指令: 请按 ${aiPersona.name} 的角色人设与性格，顺着剧情发展继续向下描写互动或补全未尽的话语，包含肢体神态描写]\n${aiPersona.name}:`;
    } else if (action === 'action_insert') {
      fullChat += `${userPersona?.name || '用户'}: [剧本/心理活动: ${message}]\n${aiPersona.name}:`;
    } else if (action === 'change_scene') {
      fullChat += `\n[场景切换提示: ${message}]\n${userPersona?.name || '用户'}: *在此场景中看向 ${aiPersona.name}*\n${aiPersona.name}:`;
    } else {
      fullChat += `${userPersona?.name || '用户'}: ${message}\n${aiPersona.name}:`;
    }

    const generationConfig = {
      temperature: 0.85,
      topP: 0.9,
      topK: 40,
      maxOutputTokens: getMaxTokensByStyle(aiPersona.replyStyle),
    };

    const result = await callWithFallback(fullChat, generationConfig, 0, 0, userApiKey);
    let reply = result.response.text();
    reply = sanitizeAIResponse(reply);
    
    if (!reply) {
      reply = '*微微点头* 嗯，我明白了。';
    }

    // 后处理：如果回复没有动作，尝试添加
    if (!reply.includes('*') && !reply.includes('【') && !reply.includes('「') && reply.length < 50) {
      const actions = ['微微点头', '轻轻笑了笑', '想了想', '看了一眼', '歪了歪头'];
      const randomAction = actions[Math.floor(Math.random() * actions.length)];
      reply = `*${randomAction}* ${reply}`;
    }

    return reply;
  } catch (error) {
    if (error.code === 'NO_API_KEY' || error.message?.includes('NO_API_KEY')) {
      throw error;
    }
    console.error('Gemini API 错误:', error);
    
    if (error.message?.includes('API key')) {
      return '(Gemini API 密钥无效，请前往【设置 ➔ API 密钥】更新配置)';
    }
    if (error.message?.includes('quota') || error.message?.includes('429')) {
      return '(API 繁忙，请稍后再试)';
    }
    if (error.message?.includes('safety')) {
      return '(内容被安全过滤器拦截，请换个话题)';
    }
    return '(AI 暂时无法回应，请稍后再试)';
  }
};

// 生成聊天建议（优化版）
const generateSuggest = async (roomId, recentMessages, contextInfo = {}) => {
  if (!genAI) {
    console.error('Gemini API 未配置');
    return getFallbackSuggestion();
  }

  try {
    const prompt = buildSuggestPrompt(recentMessages, contextInfo);
    
    const generationConfig = {
      temperature: 0.7,  // 降低温度，让输出更稳定
      topP: 0.9,
      topK: 40,
      maxOutputTokens: 60,
    };

    let result;
    try {
      result = await callWithFallback(prompt, generationConfig);
    } catch (error) {
      console.error('Gemini 调用失败:', error);
      return getFallbackSuggestion();
    }

    let suggestion = result.response.text();
    suggestion = suggestion.trim();
    suggestion = suggestion.replace(/^["']|["']$/g, '');
    
    // 过滤无意义内容
    const invalidPatterns = [
      /^[？?！!。，、]$/,           // 只有标点
      /^ww+w+$/i,                  // wwwww
      /^[哈哈呵呵嘿嘿]+$/u,         // 只有哈哈
      /^.{0,2}$/,                  // 太短（小于2字）
      /不用客/,                    // 不完整的"不客气"
      /[\u{1F600}-\u{1F64F}]/u,   // 纯表情
    ];
    
    for (const pattern of invalidPatterns) {
      if (pattern.test(suggestion)) {
        console.log('建议被过滤:', suggestion);
        return getFallbackSuggestion();
      }
    }
    
    if (suggestion.length < 4 || suggestion.length > 50) {
      return getFallbackSuggestion();
    }
    
    return suggestion;
  } catch (error) {
    console.error('生成建议失败:', error);
    return getFallbackSuggestion();
  }
};

// 降级建议列表（更自然的开场白）
const getFallbackSuggestion = () => {
  const suggestions = [
    '大家聊什么呢~',
    '有人在线吗？',
    '今天过得怎么样？',
    '有没有什么好玩的分享？',
    '最近在看什么呀？',
    '有人一起玩游戏吗？',
    '周末有什么计划吗？',
    '感觉今天好安静啊',
  ];
  const randomIndex = Math.floor(Math.random() * suggestions.length);
  return suggestions[randomIndex];
};

// 生成角色扮演初次开场白
const generateInitialGreeting = async (aiPersona, userPersona = null, relationshipType = 'friend', options = {}) => {
  const userApiKey = options.apiKey || resolveApiKey(options.user);

  try {
    const getPersonaUniqueName = (p) => {
      if (!p) return '用户';
      const num = p.sameNameNumber || p.globalNumber || '';
      return num ? `${p.name}#${num}` : p.name;
    };

    const aiUniqueName = getPersonaUniqueName(aiPersona);
    const userUniqueName = getPersonaUniqueName(userPersona);

    const relDescriptions = {
      friend: '普通好友',
      couple: '伴侣/情侣',
      soulmate: '灵魂伴侣',
      master: '师徒关系（扮演师傅）',
      apprentice: '师徒关系（扮演徒弟）'
    };
    const relDesc = relDescriptions[relationshipType] || '好友';

    const prompt = `## 剧情角色扮演开场白生成

你正在扮演 **${aiUniqueName}**。现在，你需要与对方扮演的 **${userUniqueName}** 开始一段角色扮演对话。

### 双方的角色唯一编号与身份
- 你的角色唯一编号：${aiUniqueName}
- 我的角色唯一编号：${userUniqueName}
- 你们当前的关系类型是：**${relDesc}**

### 你的角色设定
- 姓名：${aiPersona.displayName || aiPersona.name}
- 性格：${aiPersona.personality || '友善、热情'}
- 背景设定：${aiPersona.description || '一个友好的 AI 助手'}

### 对方的角色设定
- 姓名：${userPersona?.displayName || userPersona?.name || '用户'}
- 背景：${userPersona?.description || '一个普通人'}

### 要求
1. **沉浸式角色扮演**：请立即进入角色，根据你的背景设定和性格，主动对 **${userPersona?.name || '用户'}** 说一句话作为沉浸式的开场白。
2. **绝对禁止套话**：严禁出现"我是 AI"、"有什么想聊的"、"有什么可以帮您"等客服化、非剧情化的套话。
3. **包含动作和神态**：开场白中必须包含用 * 符号或 【 】 符号包裹的动作/神情神态描写（例如：*低着头双手有些局促地捏着衣角*、*双手叉腰微微一笑*）。
4. **字数与语气**：极其简短，1-2句话，符合性格特征（例如害羞、傲娇、热情等）。
5. **不要替对方行动**：不要替对方说话或做任何反应。

直接输出这句开场白，不要有任何其他解释或标记。`;

    const generationConfig = {
      temperature: 0.9,
      topP: 0.9,
      topK: 40,
      maxOutputTokens: 150,
    };

    const result = await callWithFallback(prompt, generationConfig, 0, 0, userApiKey);
    let reply = result.response.text();
    reply = sanitizeAIResponse(reply);

    if (!reply) {
      reply = `*有些局促地看着你* 你好呀...`;
    }

    return reply;
  } catch (error) {
    console.error('生成开场白失败:', error);
    return `*微笑着看着你* 你好呀，我是 ${aiPersona.name}。`;
  }
};

// 兼容旧的简单对话
const chatWithAI = async (personaName, personaDescription, message, history = [], userPersonaName = '用户', relationshipType = 'friend', userPersona = null, aiPersona = null) => {
  const simplePersona = aiPersona || {
    name: personaName,
    description: personaDescription,
    personality: '友善、热情',
    replyStyle: 'medium'
  };
  const uPersona = userPersona || { name: userPersonaName, description: '' };
  
  return chatWithAIPersona(simplePersona, message, history, uPersona, relationshipType);
};

// 导出模型配置供状态接口使用
const getModelConfig = () => ({
  primary: MODELS.primary,
  fallbacks: [MODELS.fallback1, MODELS.fallback2],
  limits: {
    'gemini-3.5-flash': { rpm: 5, tpm: 250000 },
    'gemini-2.5-flash': { rpm: 2, tpm: 250000 },
    'gemini-3.1-flash-lite': { rpm: 15, tpm: 250000 },
  }
});

module.exports = { 
  chatWithAI, 
  chatWithAIPersona,
  generateInitialGreeting,
  generateSuggest,
  getModelConfig,
  sanitizeAIResponse
};