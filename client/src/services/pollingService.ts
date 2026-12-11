// client/src/services/pollingService.ts
// 纯前端展示版空操作轮询桩（不开启任何定时器或后台轮询）

class PollingService {
  setDataSaverMode(_enabled: boolean): void {}
  register(
    _id: string,
    _fn: () => Promise<any>,
    _onSuccess: (data: any) => void,
    _onError?: (error: Error) => void,
    _customInterval?: number
  ): void {}
  unregister(_id: string): void {}
  pauseAll(): void {}
  resumeAll(): void {}
  refresh(_id: string): void {}
  getStatus(_id: string): { lastRun: number; isRunning: boolean } | null {
    return null;
  }
  destroy(): void {}
}

export const pollingService = new PollingService();