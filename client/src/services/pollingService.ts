// client/src/services/pollingService.ts

type PollingTask = {
  id: string;
  fn: () => Promise<any>;
  onSuccess: (data: any) => void;
  onError?: (error: Error) => void;
  interval: number;
  enabled: boolean;
  lastRun: number;
  timeoutId: ReturnType<typeof setTimeout> | null;
  isRunning: boolean;
};

type PollingConfig = {
  [key: string]: {
    interval: number;      // 轮询间隔（毫秒）
    enabled: boolean;      // 是否启用
  };
};

class PollingService {
  private tasks: Map<string, PollingTask> = new Map();
  private isPageVisible: boolean = true;
  private globalInterval: number = 3000; // 全局基础间隔

  // ========== 默认配置（大幅调优间隔，避免蜂窝网络频繁后台轮询耗费流量） ==========
  private defaultConfig: PollingConfig = {
    // 静默全局同步（最低 30 秒间隔）
    global_quick_sync: { interval: 30000, enabled: true },
    
    // 聊天房与未读数（在 Socket 正常连接时主要是备用同步）
    rooms: { interval: 30000, enabled: true },
    unreadCount: { interval: 30000, enabled: true },
    
    // 中频数据（好友列表、好友申请）
    friends: { interval: 45000, enabled: true },
    friendRequests: { interval: 45000, enabled: true },
    
    // 低频数据（小说列表、系统通知）
    novels: { interval: 120000, enabled: true },
    notifications: { interval: 60000, enabled: true },
    
    // 极低频数据（用户信息）
    userInfo: { interval: 300000, enabled: true },
    changelog: { interval: 600000, enabled: false },
  };

  private isDataSaver: boolean = false;

  setDataSaverMode(enabled: boolean): void {
    this.isDataSaver = enabled;
    console.log(`📶 [PollingService] 省流量模式 (Data Saver): ${enabled ? '已开启 (拉长轮询间隔/暂停次要轮询)' : '已关闭'}`);
    
    // 重新校准所有已注册任务的间隔
    for (const [id, task] of this.tasks) {
      const baseConfig = this.defaultConfig[id];
      if (baseConfig) {
        if (enabled) {
          // 省流量模式：基础轮询间隔扩展为 3 倍，且非核心后台任务及全局同步暂停
          task.interval = baseConfig.interval * 3;
          if (['novels', 'changelog', 'notifications', 'global_quick_sync'].includes(id)) {
            task.enabled = false;
          }
        } else {
          task.interval = baseConfig.interval;
          task.enabled = baseConfig.enabled;
        }
      } else if (enabled) {
        task.interval = Math.max(task.interval, 60000);
      }
    }
  }

  private handleVisibilityChange = () => {
    const wasVisible = this.isPageVisible;
    this.isPageVisible = !document.hidden;

    // 🔥 页面从隐藏变可见时，立即刷新所有任务
    if (!wasVisible && this.isPageVisible) {
      console.log('👁️ 页面重新可见，刷新所有数据');
      this.runAllTasks();
    }

    // 如果页面隐藏，暂停所有轮询
    if (!this.isPageVisible) {
      console.log('💤 页面隐藏，暂停轮询');
      this.pauseAll();
    } else {
      console.log('▶️ 页面可见，恢复轮询');
      this.resumeAll();
    }
  };

  // ========== 注册任务 ==========
  register(
    id: string,
    fn: () => Promise<any>,
    onSuccess: (data: any) => void,
    onError?: (error: Error) => void,
    customInterval?: number
  ): void {
    const config = this.defaultConfig[id];
    const interval = customInterval || config?.interval || 5000;

    if (this.tasks.has(id)) {
      // 如果已存在，更新配置
      const existing = this.tasks.get(id)!;
      existing.fn = fn;
      existing.onSuccess = onSuccess;
      existing.onError = onError;
      return;
    }

    const task: PollingTask = {
      id,
      fn,
      onSuccess,
      onError,
      interval,
      enabled: config?.enabled ?? true,
      lastRun: 0,
      timeoutId: null,
      isRunning: false,
    };

    this.tasks.set(id, task);
    this.startTask(id);
  }

  // ========== 注销任务 ==========
  unregister(id: string): void {
    const task = this.tasks.get(id);
    if (task && task.timeoutId) {
      clearTimeout(task.timeoutId);
    }
    this.tasks.delete(id);
  }

  // ========== 运行单个任务 ==========
  private async runTask(id: string): Promise<void> {
    const task = this.tasks.get(id);
    if (!task || !task.enabled || !this.isPageVisible) return;
    if (task.isRunning) return; // 防止重叠执行

    task.isRunning = true;

    try {
      const data = await task.fn();
      task.onSuccess(data);
    } catch (error) {
      if (task.onError) {
        task.onError(error as Error);
      }
      // 静默失败，不中断轮询
    } finally {
      task.isRunning = false;
      task.lastRun = Date.now();
      this.scheduleTask(id);
    }
  }

  // ========== 调度任务 ==========
  private scheduleTask(id: string): void {
    const task = this.tasks.get(id);
    if (!task || !task.enabled || !this.isPageVisible) return;

    // 动态调整间隔：根据数据变化频率
    // 如果最近有数据变化，缩短间隔；否则保持默认
    const interval = this.calculateDynamicInterval(task);

    task.timeoutId = setTimeout(() => {
      this.runTask(id);
    }, interval);
  }

  // ========== 动态调整间隔 ==========
  private calculateDynamicInterval(task: PollingTask): number {
    // 基础间隔
    let interval = task.interval;

    // 如果页面不可见，延迟加倍
    if (!this.isPageVisible) {
      interval = Math.min(interval * 3, 60000);
    }

    // 如果长时间没有变化，可以适当延长（可选的优化）
    return interval;
  }

  // ========== 启动任务 ==========
  private startTask(id: string): void {
    const task = this.tasks.get(id);
    if (!task || !task.enabled) return;

    // 立即执行一次
    this.runTask(id);
  }

  // ========== 运行所有任务 ==========
  private runAllTasks(): void {
    for (const id of this.tasks.keys()) {
      this.runTask(id);
    }
  }

  // ========== 暂停所有 ==========
  pauseAll(): void {
    for (const task of this.tasks.values()) {
      if (task.timeoutId) {
        clearTimeout(task.timeoutId);
        task.timeoutId = null;
      }
    }
  }

  // ========== 恢复所有 ==========
  resumeAll(): void {
    for (const [id, task] of this.tasks) {
      if (task.enabled && !task.timeoutId) {
        this.scheduleTask(id);
      }
    }
  }

  // ========== 手动刷新指定任务 ==========
  refresh(id: string): void {
    const task = this.tasks.get(id);
    if (!task) return;
    
    // 清除当前定时器
    if (task.timeoutId) {
      clearTimeout(task.timeoutId);
      task.timeoutId = null;
    }
    
    // 立即执行
    this.runTask(id);
  }

  // ========== 获取任务状态 ==========
  getStatus(id: string): { lastRun: number; isRunning: boolean } | null {
    const task = this.tasks.get(id);
    if (!task) return null;
    return {
      lastRun: task.lastRun,
      isRunning: task.isRunning,
    };
  }

  // ========== 销毁 ==========
  destroy(): void {
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.pauseAll();
    this.tasks.clear();
  }
}

// 单例导出
export const pollingService = new PollingService();