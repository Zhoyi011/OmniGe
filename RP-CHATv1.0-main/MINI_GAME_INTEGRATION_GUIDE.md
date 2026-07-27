# 🎮 万物阁 (OmniGe) H5 小游戏 PostMessage 对接指南

本指南供 AI 或开发者在制作/移植可嵌入万物阁平台的 H5 小游戏（如发布在 GitHub Pages, Vercel 等）时使用。

---

## 💡 一、对接原理

万物阁主站通过 `<iframe src="你的游戏URL" />` 嵌入外部 H5 小游戏。
当玩家在小游戏内完成挑战/通关时，小游戏需要通过浏览器的 `window.parent.postMessage` 向万物阁父页面发送加密/约定好的通关信号。

万物阁主站在收到合法信号后，将自动调用后端验证接口：
1. 校验用户登录状态（JWT Token）；
2. 校验活动是否在有效期且开启；
3. 校验数据库防刷记录（检查领奖次数上限 `maxClaimsPerUser`）；
4. 校验通过后自动发放 💎 **钻石** 及 **限定头像框**，并给玩家弹窗恭喜。

---

## 📡 二、PostMessage 信号协议规范

小游戏在游戏胜利或通关结算时，执行以下 JavaScript 代码：

```javascript
// 发送通关信号给万物阁主站
if (window.parent && window.parent !== window) {
  window.parent.postMessage(
    {
      type: 'OMNIGE_GAME_OVER', // 必须: 约定信号类型
      pass: true,               // 必须: 是否成功通关
      score: 100                // 可选: 玩家最终得分或通关关卡数
    },
    '*'
  );
}
```

### 字段说明：

| 字段 | 类型 | 是否必填 | 说明 |
| :--- | :--- | :--- | :--- |
| `type` | `String` | **是** | 固定为 `'OMNIGE_GAME_OVER'` (也兼容 `'GAME_OVER'`) |
| `pass` | `Boolean`| **是** | `true` 表示玩家已成功通关/达到发奖标准 |
| `score`| `Number` | 否 | 玩家游戏得分或通关用时 |

---

## 🚀 三、小游戏标准代码集成示例

在你的 H5 小游戏 JavaScript 脚本（如 `game.js` 或 HTML 内的 `<script>`）中：

```javascript
// 当玩家赢得游戏或触发通关函数时：
function onGameWin(finalScore) {
  console.log("🎉 玩家游戏通关，得分:", finalScore);

  // 1. 播放通关音效或展示游戏内结算画面
  showLocalWinUI(finalScore);

  // 2. 向万物阁主站发送领奖信号
  try {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({
        type: 'OMNIGE_GAME_OVER',
        pass: true,
        score: finalScore || 100
      }, '*');
      console.log("✅ 通关信号已成功发送至万物阁");
    }
  } catch (err) {
    console.error("❌ 发送通关信号失败:", err);
  }
}
```

---

## 🔒 四、安全防护与防刷机制

1. **后端数据库防刷**：领奖逻辑完全运行在万物阁后端服务器，前端 signal 仅作为请求触发器。即使黑客伪造 postMessage，后端数据库也会严格限制每个 ID 的领奖次数 (`maxClaimsPerUser`)。
2. **事件卸载与防重复发送**：万物阁前端组件在接收到一次有效通关信号后，会立即锁定当前领奖请求，防止频繁重复触发。
3. **活动时间范围校验**：后端会对活动的 `startTime` 与 `endTime` 进行二次服务器时间校验。

---

## 🛠️ 五、万物阁管理员导入步骤

1. 打开万物阁 -> **活动中心** -> 切换至 **【活动导入管理】**（需管理员权限）；
2. 填写入驻小游戏的 **名称、介绍、游戏 H5 网址 (embedUrl)**；
3. 配置 **通关奖励钻石数**、**限定头像框** 与 **单用户限领次数**；
4. 点击保存上架，玩家即可在活动中心直接点开并体验小游戏！
