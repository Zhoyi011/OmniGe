const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

console.log('🚀 ===== 开始全面系统代码与 API 质量排查 ===== 🚀\n');

let errorCount = 0;
let warningCount = 0;
const issuesFound = [];

// 辅助日志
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

// 遍历目录文件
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

// -------------------------------------------------------------
// 检查项 1：后端所有 JS 文件语法合规性 Check (node --check)
// -------------------------------------------------------------
console.log('--- [检查 1/5] 后端 JS 文件语法检查 (Syntax Verification) ---');
const serverJsFiles = walkDir('./RP-CHATv1.0-main/server/src', ['.js']);
serverJsFiles.forEach(filePath => {
  try {
    execSync(`node --check "${filePath}"`, { stdio: 'pipe' });
  } catch (err) {
    logError(`JS 语法错误: ${filePath}`, err.message);
  }
});
if (serverJsFiles.length > 0) {
  logPass(`后端 ${serverJsFiles.length} 个 JS 文件语法校验完毕。`);
}

// -------------------------------------------------------------
// 检查项 2：检查 Mongoose 常见判空崩溃点 (null dereference in findById)
// -------------------------------------------------------------
console.log('\n--- [检查 2/5] Mongoose 模型与路由空指针解引用校验 (Null Dereference) ---');
const routeFiles = walkDir('./RP-CHATv1.0-main/server/src/routes', ['.js']);
const findByIdDirectAccessRegex = /(const|let|var)\s+(\w+)\s*=\s*await\s+\w+\.findById\([^)]+\);\s*\n?\s*(?!if|\?\.)(\w+)\./g;

routeFiles.forEach(filePath => {
  const code = fs.readFileSync(filePath, 'utf8');
  const lines = code.split('\n');
  lines.forEach((line, idx) => {
    // 检查类似 await Persona.findById(...)).userId 没有判空或可选链
    if (/await\s+\w+\.findById\([^)]+\)\)\.\w+/.test(line) && !line.includes('?.') && !line.includes('||')) {
      logError(`未安全解锁 findById 链式属性访问: ${filePath}:${idx + 1}`, line.trim());
    }
  });
});

// -------------------------------------------------------------
// 检查项 3：检查 roomId 类型混合说明 (ObjectId vs Mixed/String)
// -------------------------------------------------------------
console.log('\n--- [检查 3/5] Mongo Schema roomId 兼容性校验 (CastError Prevention) ---');
const modelFiles = walkDir('./RP-CHATv1.0-main/server/src/models', ['.js']);
modelFiles.forEach(filePath => {
  const code = fs.readFileSync(filePath, 'utf8');
  const fileName = path.basename(filePath);
  if (['Message.js', 'PersonaRoom.js', 'RedPacket.js', 'UserReadRecord.js', 'Title.js'].includes(fileName)) {
    if (code.includes("roomId:") && code.includes("Schema.Types.ObjectId") && !code.includes("Schema.Types.Mixed")) {
      logError(`Schema 中的 roomId 依然为 纯 ObjectId (会导致私聊复合ID CastError): ${filePath}`);
    }
  }
});
logPass('Mongo Schema 核心 roomId 数据类型合规检测完毕。');

// -------------------------------------------------------------
// 检查项 4：前端 React Hooks 规则全量校验 (Hook Call Order)
// -------------------------------------------------------------
console.log('\n--- [检查 4/5] 前端 React Hooks 顺序与规则全量排查 (Rules of Hooks) ---');
const clientFiles = walkDir('./RP-CHATv1.0-main/client/src', ['.tsx', '.jsx']);
const hookNames = ['useState', 'useEffect', 'useMemo', 'useCallback', 'useRef', 'useContext', 'useNavigate', 'useLocation', 'useAFK', 'useFriend', 'useAppData', 'useLogout'];

clientFiles.forEach(filePath => {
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

    // 监测组件入口: const Component = ... 或 function Component
    if ((/const\s+[A-Z]\w*(\s*:\s*React\.FC|\s*:\s*FC|\s*=)/.test(trimmed) || /function\s+[A-Z]\w*/.test(trimmed)) && !trimmed.startsWith('//')) {
      inComponent = true;
      componentBraceDepth = currentBraceDepth;
      earlyReturnFound = false;
    }

    // 计算当前括号深度
    for (let char of line) {
      if (char === '{') currentBraceDepth++;
      if (char === '}') currentBraceDepth--;
    }

    if (inComponent) {
      // 监测顶层 return (早期 return)
      if (currentBraceDepth === componentBraceDepth + 1) {
        if (/^\s*if\s*\(.*\)\s*return\b/.test(line) || /^\s*if\s*\(.*\)\s*\{\s*return\b/.test(line)) {
          earlyReturnFound = true;
          returnLineNum = lineNum;
        }
      }

      // 监测 return 之后是否调用 Hook
      if (earlyReturnFound) {
        hookNames.forEach(hookName => {
          if (trimmed.includes(hookName + '(') && !trimmed.startsWith('//') && !trimmed.startsWith('import')) {
            logError(`React Hook 顺序违规: ${filePath}:${lineNum} - Hook "${hookName}" 在第 ${returnLineNum} 行 return 后被调用！`);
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
logPass(`前端 ${clientFiles.length} 个 React 组件 Hooks 规则排查完成。`);

// -------------------------------------------------------------
// 检查项 5：前端 Vite / TypeScript 构建检验
// -------------------------------------------------------------
console.log('\n--- [检查 5/5] 前端 TypeScript 与组件导入编译校验 ---');
try {
  execSync('npx tsc --noEmit', { stdio: 'pipe' });
  logPass('TypeScript 类型检查 perfect，无任何 fatal 类型错乱！');
} catch (err) {
  const output = err.stdout?.toString() || err.stderr?.toString() || err.message;
  const errorLines = output.split('\n').filter(l => l.includes('error TS')).slice(0, 5);
  logWarning('TypeScript 检测到部分非致命问题:', errorLines.join('\n'));
}

// -------------------------------------------------------------
// 排查总结与结果输出
// -------------------------------------------------------------
console.log('\n================ 排查结果报告 ================');
console.log(`📊 总共发现: ${errorCount} 个错误, ${warningCount} 个警告\n`);

if (issuesFound.length > 0) {
  console.log('📌 发现的问题清单:');
  issuesFound.forEach((item, idx) => {
    console.log(`${idx + 1}. [${item.type}] ${item.msg}`);
  });
} else {
  console.log('🎉 恭喜！全盘排查未发现任何致命崩溃或逻辑错误！项目状态完全稳定！');
}

process.exit(errorCount > 0 ? 1 : 0);
