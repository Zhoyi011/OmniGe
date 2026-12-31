// client/src/utils/audioFadeHelpers.ts
// 音频淡入淡出纯逻辑：0~12s 参数钳制、跨组件持久化/事件同步、平滑曲线与音源能力判定

export const MIN_AUDIO_FADE_SECONDS = 0;
export const MAX_AUDIO_FADE_SECONDS = 12;
export const AUDIO_FADE_STEP_SECONDS = 0.5;
export const DEFAULT_AUDIO_FADE_SECONDS = 0;
export const AUDIO_FADE_STORAGE_KEY = 'omnige_audio_fade_seconds_v1';
export const AUDIO_FADE_EVENT = 'omnige:audio-fade-changed';

export function clampAudioFadeSeconds(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_AUDIO_FADE_SECONDS;
  const clamped = Math.min(MAX_AUDIO_FADE_SECONDS, Math.max(MIN_AUDIO_FADE_SECONDS, value));
  return Math.round(clamped / AUDIO_FADE_STEP_SECONDS) * AUDIO_FADE_STEP_SECONDS;
}

export function readAudioFadeSeconds(): number {
  if (typeof window === 'undefined' || !window.localStorage) {
    return DEFAULT_AUDIO_FADE_SECONDS;
  }
  try {
    const raw = window.localStorage.getItem(AUDIO_FADE_STORAGE_KEY);
    if (raw === null || raw.trim() === '') return DEFAULT_AUDIO_FADE_SECONDS;
    const parsed = Number(raw);
    return clampAudioFadeSeconds(parsed);
  } catch {
    return DEFAULT_AUDIO_FADE_SECONDS;
  }
}

export function writeAudioFadeSeconds(value: number): number {
  const clamped = clampAudioFadeSeconds(value);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage?.setItem(AUDIO_FADE_STORAGE_KEY, String(clamped));
    } catch {
      // ignore storage quota errors
    }
    try {
      window.dispatchEvent(
        new CustomEvent<{ seconds: number }>(AUDIO_FADE_EVENT, {
          detail: { seconds: clamped },
        })
      );
    } catch {
      // ignore dispatch errors
    }
  }
  return clamped;
}

export function subscribeAudioFadeSeconds(
  listener: (seconds: number) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleCustomEvent = (event: Event) => {
    const detail = (event as CustomEvent<{ seconds?: number }>).detail;
    if (typeof detail?.seconds === 'number') {
      listener(clampAudioFadeSeconds(detail.seconds));
    }
  };

  const handleStorage = (event: StorageEvent) => {
    if (event.key !== AUDIO_FADE_STORAGE_KEY) return;
    listener(readAudioFadeSeconds());
  };

  window.addEventListener(AUDIO_FADE_EVENT, handleCustomEvent);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(AUDIO_FADE_EVENT, handleCustomEvent);
    window.removeEventListener('storage', handleStorage);
  };
}

/**
 * 平滑缓入缓出曲线（余弦插值），避免线性音量变化听起来突兀
 */
export function computeFadeVolumeAtProgress(
  startVolume: number,
  targetVolume: number,
  progress: number
): number {
  const start = Number.isFinite(startVolume) ? Math.min(1, Math.max(0, startVolume)) : 0;
  const target = Number.isFinite(targetVolume) ? Math.min(1, Math.max(0, targetVolume)) : 0;
  const t = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 1;
  const eased = 0.5 - 0.5 * Math.cos(Math.PI * t);
  const val = start + (target - start) * eased;
  return Math.min(1, Math.max(0, val));
}

/**
 * 曲尾自然淡出增益乘数（0~1）。未启用淡出或剩余时间大于 fadeSec 时返回 1。
 */
export function computeFadeOutMultiplier(
  remainingSeconds: number,
  fadeSeconds: number
): number {
  const fade = clampAudioFadeSeconds(fadeSeconds);
  if (fade <= 0) return 1;
  if (!Number.isFinite(remainingSeconds) || remainingSeconds >= fade) return 1;
  if (remainingSeconds <= 0) return 0;
  return computeFadeVolumeAtProgress(0, 1, remainingSeconds / fade);
}

/**
 * 判定当前音源是否支持程序化渐变控制音量（仅音频直链与 YouTube IFrame API 支持）
 */
export function supportsProgrammaticVolumeFade(sourceKind?: string | null): boolean {
  return sourceKind === 'audio' || sourceKind === 'youtube';
}
