const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

console.log('🚀 ===== 开始第三部分【墨香阁】与 第四部分【天仪阁】深度排查 ===== 🚀\n');

let errorCount = 0;
let warningCount = 0;
const issuesFound = [];

function logPass(msg) {
  console.log(`✅ [PASS] ${msg}`);
}

function logError(msg, detail = '') {
  errorCount++;
  console.error(`❌ [ERROR] ${msg}`);
  if (detail) console.error(`   └─ Detail: ${detail}`);
  issuesFound.push({ type: 'ERROR', msg, detail });
}

function logWarning(msg, detail = '') {
  warningCount++;
  console.warn(`⚠️ [WARN] ${msg}`);
  if (detail) console.warn(`   └─ Detail: ${detail}`);
  issuesFound.push({ type: 'WARN', msg, detail });
}

function walkDir(dir, fileExts = []) {
  let results = [];
  if (!fs.existsSync(dir)) return results;
  const list = fs.readdirSync(dir);
  list.forEach(file => {
    const fullPath = path.join(dir, file);
    const stat = fs.statSync(fullPath);
    if (stat && stat.isDirectory()) {
      results = results.concat(walkDir(fullPath, fileExts));
    } else {
      if (fileExts.length === 0 || fileExts.some(ext => file.endsWith(ext))) {
        results.push(fullPath);
      }
    }
  });
  return results;
}

// =============================================================
// 第三部分：墨香阁 (Novel) 深度排查
// =============================================================
console.log('--- [第三部分] 墨香阁 (Novel) 语法、API 与逻辑排查 ---');

// 1. 检查后端 novel.js 语法及空指针风险
const novelRoutePath = './RP-CHATv1.0-main/server/src/routes/novel.js';
if (fs.existsSync(novelRoutePath)) {
  try {
    execSync(`node --check "${novelRoutePath}"`, { stdio: 'pipe' });
    logPass('后端 novel.js 路由语法检查通过！');
  } catch (err) {
    logError('后端 novel.js 存在语法错误', err.message);
  }

  const novelRouteCode = fs.readFileSync(novelRoutePath, 'utf8');
  // 检查是否存在未判空的 req.userId 或 findById 结果操作
  if (/await\s+Novel\.findById\([^)]+\)\)\./.test(novelRouteCode)) {
    logError('novel.js 中存在未判空的 findById 属性访问！');
  }
} else {
  logError('未找到后端 novel.js 路由文件！');
}

// 2. 检查前端 墨香阁 页面与组件 Hooks 规则
const novelClientFiles = walkDir('./RP-CHATv1.0-main/client/src/pages/novel', ['.tsx', '.jsx', '.ts']);
const hookNames = ['useState', 'useEffect', 'useMemo', 'useCallback', 'useRef', 'useContext', 'useNavigate', 'useLocation', 'useAFK', 'useFrame'];

novelClientFiles.forEach(filePath => {
  const code = fs.readFileSync(filePath, 'utf8');
  const lines = code.split('\n');

  let inComponent = false;
  let componentBraceDepth = 0;
  let currentBraceDepth = 0;
  let earlyReturnFound = false;
  let returnLineNum = 0;

  lines.forEach((line, idx) => {
    const lineNum = idx + 1;
    const trimmed = line.trim();

    if ((/const\s+[A-Z]\w*(\s*:\s*React\.FC|\s*:\s*FC|\s*=)/.test(trimmed) || /function\s+[A-Z]\w*/.test(trimmed)) && !trimmed.startsWith('//')) {
      inComponent = true;
      componentBraceDepth = currentBraceDepth;
      earlyReturnFound = false;
    }

    for (let char of line) {
      if (char === '{') currentBraceDepth++;
      if (char === '}') currentBraceDepth--;
    }

    if (inComponent) {
      if (currentBraceDepth === componentBraceDepth + 1) {
        if (/^\s*if\s*\(.*\)\s*return\b/.test(line) || /^\s*if\s*\(.*\)\s*\{\s*return\b/.test(line)) {
          earlyReturnFound = true;
          returnLineNum = lineNum;
        }
      }

      if (earlyReturnFound) {
        hookNames.forEach(hookName => {
          if (trimmed.includes(hookName + '(') && !trimmed.startsWith('//') && !trimmed.startsWith('import')) {
            logError(`墨香阁 React Hook 顺序违规: ${filePath}:${lineNum} - Hook "${hookName}" 在第 ${returnLineNum} 行 return 后被调用！`);
          }
        });
      }
    }

    if (inComponent && currentBraceDepth <= componentBraceDepth) {
      inComponent = false;
      earlyReturnFound = false;
    }
  });
});
logPass(`墨香阁 ${novelClientFiles.length} 个前端文件及组件校验完成。`);


// =============================================================
// 第四部分：天仪阁 (TianyiGe) 深度排查
// =============================================================
console.log('\n--- [第四部分] 天仪阁 (TianyiGe) 3D、组件与 Hooks 排查 ---');

const tianyigeFiles = [
  ...walkDir('./RP-CHATv1.0-main/client/src/pages/tianyige', ['.tsx', '.jsx', '.ts']),
  ...walkDir('./RP-CHATv1.0-main/client/src/components/tianyige', ['.tsx', '.jsx', '.ts'])
];

tianyigeFiles.forEach(filePath => {
  const code = fs.readFileSync(filePath, 'utf8');
  const lines = code.split('\n');

  let inComponent = false;
  let componentBraceDepth = 0;
  let currentBraceDepth = 0;
  let earlyReturnFound = false;
  let returnLineNum = 0;

  lines.forEach((line, idx) => {
    const lineNum = idx + 1;
    const trimmed = line.trim();

    if ((/const\s+[A-Z]\w*(\s*:\s*React\.FC|\s*:\s*FC|\s*=)/.test(trimmed) || /function\s+[A-Z]\w*/.test(trimmed)) && !trimmed.startsWith('//')) {
      inComponent = true;
      componentBraceDepth = currentBraceDepth;
      earlyReturnFound = false;
    }

    for (let char of line) {
      if (char === '{') currentBraceDepth++;
      if (char === '}') currentBraceDepth--;
    }

    if (inComponent) {
      if (currentBraceDepth === componentBraceDepth + 1) {
        if (/^\s*if\s*\(.*\)\s*return\b/.test(line) || /^\s*if\s*\(.*\)\s*\{\s*return\b/.test(line)) {
          earlyReturnFound = true;
          returnLineNum = lineNum;
        }
      }

      if (earlyReturnFound) {
        hookNames.forEach(hookName => {
          if (trimmed.includes(hookName + '(') && !trimmed.startsWith('//') && !trimmed.startsWith('import')) {
            logError(`天仪阁 React Hook 顺序违规: ${filePath}:${lineNum} - Hook "${hookName}" 在第 ${returnLineNum} 行 return 后被调用！`);
          }
        });
      }
    }

    if (inComponent && currentBraceDepth <= componentBraceDepth) {
      inComponent = false;
      earlyReturnFound = false;
    }
  });
});
logPass(`天仪阁 ${tianyigeFiles.length} 个 3D/星球组件及页面 Hooks 校验完成。`);

// 检查 TypeScript 静态类型编译
console.log('\n--- 全量 TypeScript 编译检测 ---');
try {
  execSync('npx tsc --noEmit', { stdio: 'pipe' });
  logPass('墨香阁与天仪阁全量代码 TypeScript 编译完好无损！');
} catch (err) {
  const output = err.stdout?.toString() || err.stderr?.toString() || err.message;
  logError('TypeScript 编译抛出致命错误', output.split('\n').slice(0, 5).join('\n'));
}

console.log('\n================ 第三与第四部分排查总结 ================');
console.log(`📊 发现错误: ${errorCount} 个, 警告: ${warningCount} 个\n`);

if (errorCount === 0) {
  console.log('🎉 墨香阁与天仪阁深度排查完成，全部通过校验，无错误！');
} else {
  console.log('⚠️ 请按清单修复错误！');
}

process.exit(errorCount > 0 ? 1 : 0);
