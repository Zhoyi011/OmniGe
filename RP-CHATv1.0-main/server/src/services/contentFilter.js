// ==================== 脏话过滤服务 ====================
console.log('🔧 [contentFilter] 初始化脏话过滤模块...');

// 自定义脏话列表（中英文）
const badWords = [
    // 英文脏话
    'fuck', 'shit', 'asshole', 'bitch', 'damn', 'hell', 'cunt', 'dick', 'pussy',
    'cock', 'whore', 'slut', 'bastard', 'wanker', 'twat', 'crap',
    // 中文脏话
    '傻逼', '你他妈', '操你妈', '白痴', '脑残', '废物', '垃圾', '弱智', '智障',
    '笨蛋', '蠢货', 'sb', 'cnm', 'nmsl', 'wcnm', 'tmd', 'mdzz'
];

console.log(`📋 [contentFilter] 已加载 ${badWords.length} 个过滤词`);

/**
 * 获取过滤词的精确匹配正则（英文使用单词边界过滤，防止误判 hello, shell 等）
 * @param {string} word 
 * @returns {RegExp}
 */
function getRegexForWord(word) {
    const isEnglish = /^[a-zA-Z]+$/.test(word);
    if (isEnglish) {
        // 使用 \b 匹配独立的英文单词
        return new RegExp(`\\b${word}\\b`, 'gi');
    } else {
        return new RegExp(word, 'gi');
    }
}

/**
 * 过滤消息中的脏话
 * @param {string} content - 原始消息内容
 * @returns {string} 过滤后的内容
 */
function filterMessage(content) {
    console.log(`🔍 [contentFilter] 开始过滤消息，原始长度: ${content?.length || 0}`);
    
    if (!content) {
        console.log(`⚠️ [contentFilter] 消息为空，返回空字符串`);
        return '';
    }
    
    let filtered = content;
    let replacedCount = 0;
    
    badWords.forEach(word => {
        const regex = getRegexForWord(word);
        const before = filtered;
        filtered = filtered.replace(regex, (match) => '【已屏蔽脏话】'.repeat(match.length));
        if (before !== filtered) {
            replacedCount++;
            console.log(`  🚫 [contentFilter] 过滤词 "${word}" 被替换`);
        }
    });
    
    if (replacedCount > 0) {
        console.log(`✅ [contentFilter] 过滤完成，共替换 ${replacedCount} 种脏话`);
    } else {
        console.log(`✅ [contentFilter] 消息干净，无需过滤`);
    }
    
    return filtered;
}

/**
 * 检查消息是否干净（不含脏话）
 * @param {string} content - 消息内容
 * @returns {boolean}
 */
function isClean(content) {
    if (!content) {
        console.log(`⚠️ [contentFilter] 检查空消息，返回 true`);
        return true;
    }
    
    const isCleanResult = !badWords.some(word => {
        const regex = getRegexForWord(word);
        // 使用 regex.test 并在匹配后重置 lastIndex (由于 regex 是带 g 标志的)
        regex.lastIndex = 0;
        return regex.test(content);
    });
    console.log(`🔍 [contentFilter] 消息${isCleanResult ? '干净✅' : '含脏话❌'}`);
    
    return isCleanResult;
}

console.log('✅ [contentFilter] 脏话过滤模块初始化完成');
module.exports = { filterMessage, isClean };
