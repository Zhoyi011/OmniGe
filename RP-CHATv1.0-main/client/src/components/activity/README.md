# 🎮 万物阁 (OmniGe) H5 小游戏 AI & 开发者接入指南

本 README 专门供 AI Studio 智能体或小游戏开发者在制作、移植、嵌入 H5 小游戏到万物阁平台时作为标准规范使用。

---

## 📌 一、核心原理与通信架构

万物阁平台使用 React `<iframe>` 标签无缝嵌入外部 H5 小游戏（如 GitHub Pages、Vercel 部署的项目）。
当玩家在小游戏中完成挑战或成功通关时，小游戏需通过跨文档通信 API `window.parent.postMessage` 向万物阁父窗口发送通关信号。

万物阁前端在监听到合法信号后，会自动调用后端接口触发发奖逻辑（钻石 + 限定头像框），并在界面显示高质感通关弹窗。

---

## 📡 二、postMessage 信号发送规范

在小游戏通关/胜利的结算点，必须执行以下代码：

```javascript
/**
 * 向万物阁主站发送游戏通关信号
 * @param {number} finalScore 玩家本次游戏的得分或关卡数
 */
function sendOmniGeGameOverSignal(finalScore = 100) {
  if (window.parent && window.parent !== window) {
    window.parent.postMessage(
      {
        type: 'OMNIGE_GAME_OVER', // 必须: 通关信号暗号
        pass: true,               // 必须: 标记为通关成功
        score: finalScore         // 可选: 最终分数
      },
      '*'                         // 目标源: 允许跨域 postMessage
    );
    console.log('✅ [MiniGame] 成功向万物阁主页发送通关信号!');
  } else {
    console.warn('⚠️ [MiniGame] 当前未处于万物阁 iframe 环境中');
  }
}
```

### 参数详细说明：
| 属性名 | 类型 | 是否必填 | 说明 |
| :--- | :--- | :--- | :--- |
| `type` | `string` | **是** | 固定值 `'OMNIGE_GAME_OVER'` (同时向下兼容 `'GAME_OVER'`) |
| `pass` | `boolean` | **是** | 固定为 `true` 表示玩家已成功通关/达到发奖条件 |
| `score` | `number` | 否 | 玩家最终成绩或得分（默认为 100） |

---

## 🛡️ 三、iframe 沙箱权限配置 (Sandbox Rules)

万物阁 `ActivityRunner.tsx` 在嵌入外部 H5 游戏时，采用了安全的 `sandbox` 策略配置：

```html
<iframe
  src="https://your-game-url.github.io/"
  title="游戏名称"
  sandbox="allow-scripts allow-same-origin allow-popups"
  className="w-full h-full border-0"
/>
```

### 注意事项：
1. **`allow-scripts`**：允许 H5 游戏运行 JavaScript 脚本；
2. **`allow-same-origin`**：允许 H5 游戏加载同源资源（如 Web Audio、LocalStorage、Canvas 贴图）；
3. **`allow-popups`**：允许 H5 游戏在必要时弹出新页面；
4. **避免限制**：请勿在小游戏中企图直接访问父页面的 `window.parent.document` 或 `window.parent.localStorage`（这会被浏览器同源策略拦截），所有数据交互**必须**严格通过 `postMessage` 进行。

---

## 🔒 四、后端发奖与防刷规则

万物阁后端（`server/routes/activity.js`）会对领奖请求进行以下安全防刷校验：
1. **JWT 身份认证**：只有登录状态的用户才能领奖；
2. **活动有效期校验**：检测当前服务器时间是否在 `startTime` 和 `endTime` 之间；
3. **活动开关校验**：只有 `isActive = true` 的活动才允许触发发奖；
4. **单用户次数上限 (`maxClaimsPerUser`)**：通过 `ActivityClaim` 数据库模型记录用户领奖记录，超过最大允许领奖次数后将拒绝并发回明确提示；
5. **数据库原子操作**：钻石增量与头像框绑定采用原子更新，确保奖励发放不重不漏。

---

## 🎨 五、跨设备响应式布局支持 (三设备优化)

万物阁活动中心与小游戏运行器针对 **Desktop（桌面端）**、**Tablet（平板端）** 与 **Mobile（移动端）** 进行了深度适配：
- **手机端 (Mobile, <640px)**：顶部导航栏自动精简，高频操作一键触达，游戏视口保持 100% 满屏无挤压；
- **平板端 (Tablet, 640px~1024px)**：弹窗自适应宽度，多列卡片网格自动平滑调整为 2 列；
- **桌面端 (Desktop, >1024px)**：3 列精美卡片展示、毛玻璃高质感沉浸式游戏体验。
