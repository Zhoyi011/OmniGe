// client/src/services/permissionHelpers.ts
// 纯函数权限状态机与跨端引导文案工具（可直接在 Node.js 单元测试中导入）

export type AppPermission =
  | 'camera'
  | 'microphone'
  | 'notifications'
  | 'storage'
  | 'clipboard';

export type PermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';

export type PermissionPlatform = 'capacitor' | 'tauri' | 'web';

export interface PermissionMeta {
  title: string;
  purpose: string;
  browserSteps: string;
  nativeSteps: string;
}

export const PERMISSION_META: Record<AppPermission, PermissionMeta> = {
  camera: {
    title: '相机 / 镜头权限',
    purpose: '用于扫描群聊邀请、角色名片与万物阁二维码。',
    browserSteps: '请点击浏览器地址栏左侧的站点信息/锁形图标，将「摄像头」设为允许后重试。',
    nativeSteps: '请在系统设置 → 应用 → 万物阁 → 权限中开启「相机」后返回重试。',
  },
  microphone: {
    title: '麦克风权限',
    purpose: '用于语音频道上麦发言与聊天室长按发送语音消息。',
    browserSteps: '请点击浏览器地址栏左侧的站点信息/锁形图标，将「麦克风」设为允许后重试。',
    nativeSteps: '请在系统设置 → 应用 → 万物阁 → 权限中开启「麦克风」后返回重试。',
  },
  notifications: {
    title: '通知权限',
    purpose: '用于在后台或切换群聊时及时提醒新消息、@提及与回复。',
    browserSteps: '请点击浏览器地址栏左侧的站点信息/锁形图标，将「通知」设为允许后刷新或重试。',
    nativeSteps: '请在系统设置 → 应用 → 万物阁 → 通知中开启「允许通知」后返回重试。',
  },
  storage: {
    title: '相册 / 文件读取权限',
    purpose: '用于从相册选择图片发送、发布动态配图或识别图片二维码。',
    browserSteps: '请确认浏览器未拦截文件选择器，并重新点击选择图片。',
    nativeSteps: '请在系统设置 → 应用 → 万物阁 → 权限中开启「照片和视频 / 存储」后返回重试。',
  },
  clipboard: {
    title: '剪贴板权限',
    purpose: '用于快速复制聊天内容、邀请码、角色名片链接与识别文本。',
    browserSteps: '请点击浏览器地址栏右侧或站点设置中的「剪贴板」设为允许，或手动选中复制。',
    nativeSteps: '请在系统应用设置中确认万物阁未受剪贴板访问限制后重试。',
  },
};

export const NOTIFICATION_NEVER_REMIND_KEY = 'omnige_notif_prompt_never_remind_v1';

export function normalizePermissionState(raw: unknown): PermissionState {
  if (typeof raw !== 'string') return 'prompt';
  const v = raw.trim().toLowerCase();
  if (v === 'granted') return 'granted';
  if (v === 'denied' || v === 'blocked') return 'denied';
  if (v === 'prompt' || v === 'default' || v === 'prompt-with-rationale') return 'prompt';
  if (v === 'unsupported' || v === 'unavailable') return 'unsupported';
  return 'prompt';
}

export function shouldOpenSystemSettingsAfterAttempt(params: {
  platform: PermissionPlatform;
  state: PermissionState;
  permanentlyDenied: boolean;
  nativeRequestFailed?: boolean;
}): boolean {
  if (params.platform !== 'capacitor') return false;
  if (params.state === 'granted') return false;
  return Boolean(params.permanentlyDenied || params.nativeRequestFailed || params.state === 'denied');
}

export function shouldShowStartupNotificationPrompt(params: {
  state: PermissionState;
  neverRemind: boolean;
  dismissedThisSession: boolean;
}): boolean {
  if (params.state === 'granted' || params.state === 'unsupported') return false;
  if (params.neverRemind) return false;
  if (params.dismissedThisSession) return false;
  return true;
}

export function getPermissionGuideCopy(
  permission: AppPermission,
  platform: PermissionPlatform
): { title: string; description: string; hint: string; canOpenSettings: boolean } {
  const meta = PERMISSION_META[permission];
  const isCapacitor = platform === 'capacitor';
  return {
    title: `需要开启「${meta.title}」`,
    description: meta.purpose,
    hint: isCapacitor ? meta.nativeSteps : meta.browserSteps,
    canOpenSettings: isCapacitor,
  };
}
