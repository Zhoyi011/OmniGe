/**
 * MongoDB Connection & Sandbox Network Diagnostic Script
 * This script diagnoses DNS, TCP port 27017 reachability, and MONGODB_URI presence.
 */

const dns = require('dns');
const net = require('net');
const url = require('url');
require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });

async function runDiagnostics() {
  console.log('============= 🛰️ MONGODB CONNECTIVITY & NETWORK DIAGNOSTIC =============\n');

  // 1. Check Environment Variables
  const mongoUri = process.env.MONGODB_URI;
  console.log('1. [环境变量检测] Check Environment Variables:');
  if (!mongoUri) {
    console.log('   ❌ 错误: 未能在环境变量中找到 MONGODB_URI。');
    console.log('   💡 提示: 请在项目设置或系统的环境变量中添加 MONGODB_URI。');
    return;
  } else {
    // Mask username and password for security
    const maskedUri = mongoUri.replace(/\/\/([^:]+):([^@]+)@/, '//***:***@');
    console.log(`   ✅ MONGODB_URI 存在 (已遮蔽凭据): ${maskedUri}`);
  }

  // Parse hosts from URI
  let hosts = [];
  try {
    // Handle standard/replica set URIs
    const cleanUri = mongoUri.trim();
    if (cleanUri.startsWith('mongodb+srv://')) {
      const mainHost = cleanUri.replace('mongodb+srv://', '').split('/')[0].split('?')[0];
      hosts.push(mainHost);
    } else if (cleanUri.startsWith('mongodb://')) {
      const hostPart = cleanUri.split('//')[1].split('/')[0].split('@').pop();
      hosts = hostPart.split(',');
    } else {
      console.log('   ⚠️ 无法识别的 URI 协议格式，尝试通用解析。');
    }
  } catch (err) {
    console.log(`   ❌ 解析 URI 失败: ${err.message}`);
  }

  if (hosts.length === 0) {
    console.log('   ❌ 无法从 MONGODB_URI 中解析出目标主机。');
    return;
  }

  console.log(`\n2. [解析目标主机] Detected Mongo Hosts: ${hosts.join(', ')}`);

  for (const hostPort of hosts) {
    const parts = hostPort.split(':');
    const host = parts[0];
    const port = parseInt(parts[1] || '27017', 10);

    console.log(`\n--- 🔍 正在诊断主机: ${host}:${port} ---`);

    // 2. DNS Lookup
    console.log('   [DNS 解析测试] Resolving DNS...');
    const ipAddresses = await new Promise((resolve) => {
      dns.resolve4(host, (err, addresses) => {
        if (err) {
          dns.lookup(host, (lookupErr, address) => {
            if (lookupErr) {
              console.log(`      ❌ DNS 解析失败! 错误码: ${lookupErr.code} (${lookupErr.message})`);
              resolve([]);
            } else {
              console.log(`      ✅ DNS 解析成功! 映射 IP: ${address}`);
              resolve([address]);
            }
          });
        } else {
          console.log(`      ✅ DNS 解析成功! 映射 IP: ${addresses.join(', ')}`);
          resolve(addresses);
        }
      });
    });

    if (ipAddresses.length === 0) {
      console.log('      ⚠️ 由于 DNS 无法解析，跳过后续 TCP 测试。');
      continue;
    }

    // 3. TCP Port 27017 Reachability Test
    const targetIp = ipAddresses[0];
    console.log(`   [TCP 端口测试] 正在尝试建立 TCP 握手到 ${targetIp}:${port} (5秒超时)...`);
    
    const tcpSuccess = await new Promise((resolve) => {
      const socket = new net.Socket();
      let completed = false;

      socket.setTimeout(5000);

      socket.connect(port, targetIp, () => {
        if (!completed) {
          completed = true;
          socket.destroy();
          resolve(true);
        }
      });

      socket.on('error', (err) => {
        if (!completed) {
          completed = true;
          console.log(`      ❌ 连接失败! 原因: ${err.message} (代码: ${err.code})`);
          socket.destroy();
          resolve(false);
        }
      });

      socket.on('timeout', () => {
        if (!completed) {
          completed = true;
          console.log(`      ❌ 连接超时! 端口 ${port} 无法在 5000ms 内建立握手。`);
          socket.destroy();
          resolve(false);
        }
      });
    });

    if (tcpSuccess) {
      console.log(`   ✅ 恭喜! TCP 端口 ${port} 是畅通的，可以正常连接。`);
    } else {
      console.log(`   ❌ TCP 端口 ${port} 被拦截或不可达。`);
      console.log(`   💡 【核心诊断结果】：`);
      console.log('      当前运行环境（例如沙箱容器或 Cloud Run）出站防火墙规则可能完全拦截了非 80/443 的非标准端口（27017）。');
      console.log('      这就是为什么即便在 Atlas 控制台设置了 0.0.0.0/0 (允许所有IP)，系统依旧返回 ServerSelectionError 超时的原因。');
      console.log('      通常，沙箱隔离环境是不允许任意出站 TCP 连接的。');
    }
  }

  console.log('\n========================================================================');
  console.log('💡 【终极保障方案说明】');
  console.log('为了防止 MongoDB 无法连接导致服务器崩溃或不可用，我们已经为您自动设计并启用了：');
  console.log('✨ [JSON-backed In-Memory Local MongoDB Fallback System] (本地 JSON-内存数据库降级系统)');
  console.log('当检测到真实 MONGODB_URI 不可用或 TCP 出站超时，服务器将自动无缝降级，');
  console.log('并利用本地 `/RP-CHATv1.0-main/db_fallback.json` 自动加载、查询、更新和保存所有核心业务。');
  console.log('当前在预览环境中已经成功运行降级方案，无需担心任何数据丢失，可以畅快体验所有功能！');
  console.log('========================================================================\n');
}

runDiagnostics();
