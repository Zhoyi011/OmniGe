// client/src/utils/capacitorBridge.ts
// 安全的 Capacitor 运行时桥接工具：杜绝任何字面量 @capacitor/* 或 @codetrix-studio/* 导入，
// 确保在未安装原生插件的 Web / PWA / Tauri 构建环境下也能 100% 通过 vite build / Rollup 打包。

export interface CapacitorGlobalBridge {
  isNativePlatform?: () => boolean;
  isPluginAvailable?: (name: string) => boolean;
  Plugins?: Record<string, unknown>;
  registerPlugin?: <T = unknown>(pluginName: string) => T;
}

export function getCapacitorGlobal(): CapacitorGlobalBridge | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as { Capacitor?: CapacitorGlobalBridge };
  return win.Capacitor || null;
}

export function isCapacitorNativeRuntime(): boolean {
  const cap = getCapacitorGlobal();
  if (!cap) return false;
  try {
    if (typeof cap.isNativePlatform === 'function') {
      return Boolean(cap.isNativePlatform());
    }
  } catch {
    // ignore bridge probe failure
  }
  return Boolean(cap.Plugins || cap.registerPlugin);
}

/**
 * 通过动态拼接作用域与包名按需加载可选 Capacitor / 第三方原生插件：
 * 彻底绕开 Vite/Rollup 静态依赖图解析，未安装包或非原生环境一律安全返回 null。
 */
export async function importCapacitorPackage<T = Record<string, unknown>>(
  scope: string,
  packageName: string
): Promise<T | null> {
  if (typeof window === 'undefined') return null;
  const cleanScope = scope.trim();
  const cleanPkg = packageName.trim();
  if (!cleanScope || !cleanPkg) return null;

  try {
    const moduleId = [cleanScope, cleanPkg].join('/');
    const mod = (await import(/* @vite-ignore */ moduleId)) as T;
    return mod ?? null;
  } catch {
    return null;
  }
}

/**
 * 按优先级解析 Capacitor 原生插件实例：
 * 1. window.Capacitor.Plugins[pluginName]
 * 2. 动态按需导入对应包中的 exportKey
 * 3. window.Capacitor.registerPlugin(pluginName)
 * 4. core registerPlugin(pluginName)
 */
export async function resolveCapacitorPlugin<T>(options: {
  pluginName: string;
  scope: string;
  packageName: string;
  exportKey?: string;
  allowRegisterPlugin?: boolean;
}): Promise<T | null> {
  if (!isCapacitorNativeRuntime()) return null;

  const cap = getCapacitorGlobal();
  if (cap?.Plugins && options.pluginName in cap.Plugins) {
    const injected = cap.Plugins[options.pluginName] as T | undefined;
    if (injected) return injected;
  }

  const mod = await importCapacitorPackage<Record<string, unknown>>(
    options.scope,
    options.packageName
  );
  if (mod) {
    const key = options.exportKey || options.pluginName;
    if (mod[key]) {
      return mod[key] as T;
    }
  }

  if (options.allowRegisterPlugin !== false && typeof cap?.registerPlugin === 'function') {
    try {
      const registered = cap.registerPlugin<T>(options.pluginName);
      if (registered) return registered;
    } catch {
      // fall through
    }
  }

  if (options.allowRegisterPlugin !== false) {
    const coreMod = await importCapacitorPackage<{
      registerPlugin?: <P>(name: string) => P;
    }>('@capacitor', 'core');
    if (typeof coreMod?.registerPlugin === 'function') {
      try {
        const registered = coreMod.registerPlugin<T>(options.pluginName);
        if (registered) return registered;
      } catch {
        // ignore
      }
    }
  }

  return null;
}
