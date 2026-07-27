# 🎮 万物阁 (OmniGe) H5 小游戏 & 活动中心

项目已成功整合 **H5 小游戏与动态活动中心系统**，支持外部 H5 小游戏（如 GitHub Pages、Vercel 部署）通过安全 `postMessage` 机制接入万物阁，实现通关自动发放 💎 钻石与限定头像框。

---

## 📖 小游戏 AI & 开发者接入指南 (Mini-Game Developer Integration)

小游戏开发者或 AI 在制作可嵌入万物阁的小游戏时，请遵循以下规范：

### 1. 发送通关信号 (postMessage)

当玩家在 H5 小游戏中通关时，小游戏代码中调用：

```javascript
if (window.parent && window.parent !== window) {
  window.parent.postMessage(
    {
      type: 'OMNIGE_GAME_OVER', // 必须: 约定暗号
      pass: true,               // 必须: 标识通关成功
      score: 100                // 可选: 分数
    },
    '*'                         // 允许跨域 postMessage
  );
}
```

### 2. 沙箱权限配置 (Iframe Sandbox)

万物阁客户端在嵌入游戏时提供以下 `sandbox` 规则：
```html
<iframe
  src="https://your-game-url.github.io/"
  sandbox="allow-scripts allow-same-origin allow-popups"
/>
```

---

## 🛠️ 三设备响应式支持 (Responsive Support)

- **桌面端 (Desktop)**：高质感毛玻璃全屏体验，3列卡片展示与管理。
- **平板端 (Tablet)**：平滑网格拉伸与无缝预览。
- **移动端 (Mobile)**：触控友好，单列大图与快速游戏启动。
