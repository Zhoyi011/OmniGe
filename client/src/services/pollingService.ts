// client/src/services/pollingService.ts
// 纯前端展示版空操作轮询桩（不开启任何定时器或后台轮询）

class PollingService {
  setDataSaverMode(_enabled: boolean): void {
    void _enabled;
  }
  register<T = unknown>(
    _id: string,
    _fn: () => Promise<T>,
    _onSuccess: (data: T) => void,
    _onError?: (error: Error) => void,
    _customInterval?: number
  ): void {
    void _id;
    void _fn;
    void _onSuccess;
    void _onError;
    void _customInterval;
  }
  unregister(_id: string): void {
    void _id;
  }
  pauseAll(): void {}
  resumeAll(): void {}
  refresh(_id: string): void {
    void _id;
  }
  getStatus(_id: string): { lastRun: number; isRunning: boolean } | null {
    void _id;
    return null;
  }
  destroy(): void {}
}

export const pollingService = new PollingService();