// client/src/components/qrcode/QRCodeScannerModal.tsx
import React, { useEffect, useState, useRef, useCallback } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  X,
  Camera,
  Image as ImageIcon,
  QrCode,
  AlertCircle,
  RefreshCw,
  Flashlight,
  SwitchCamera,
  Keyboard,
  ArrowRight,
  Copy,
  Check,
} from 'lucide-react';
import { parseQRCode, type QRParseResult } from '../../utils/qrProtocol';
import { savePendingAction } from '../../utils/pendingActionHelper';
import { openSmartLink } from '../../utils/openSmartLink';
import { ensurePermission } from '../../services/permissionService';
import { copyTextWithPermission } from '../../utils/clipboard';
import toast from 'react-hot-toast';

export interface Props {
  isOpen: boolean;
  onClose: () => void;
  currentUser?: unknown;
  onScanSuccess?: (result: QRParseResult) => void;
  onRequireAuth?: (hint?: string) => void;
}

type ScanTab = 'camera' | 'album' | 'manual';

export const QRCodeScannerModal: React.FC<Props> = ({
  isOpen,
  onClose,
  currentUser,
  onScanSuccess,
  onRequireAuth,
}) => {
  const [activeTab, setActiveTab] = useState<ScanTab>('camera');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [isProcessingFile, setIsProcessingFile] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [plainResultText, setPlainResultText] = useState<string | null>(null);
  const [copiedPlain, setCopiedPlain] = useState(false);

  const html5QrcodeRef = useRef<Html5Qrcode | null>(null);
  const fileDecoderRef = useRef<Html5Qrcode | null>(null);
  const scannerRegionId = 'omnige-qr-camera-region';
  const fileRegionId = 'omnige-qr-file-region';
  const lastScannedTimeRef = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const triggerSuccessFeedback = () => {
    try {
      if (typeof window !== 'undefined' && navigator?.vibrate) {
        navigator.vibrate([80, 40, 80]);
      }
    } catch {
      // ignore vibration unsupported
    }
  };

  const stopCamera = useCallback(async () => {
    setTorchOn(false);
    setTorchSupported(false);
    const instance = html5QrcodeRef.current;
    if (instance) {
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
        instance.clear();
      } catch {
        // ignore stop/clear error on unmount
      }
    }
    setIsScanning(false);
  }, []);

  const resolveCustomCodeOrQR = useCallback((rawText: string): QRParseResult => {
    const trimmed = rawText.trim();
    if (/^RM-[A-Z0-9]+$/i.test(trimmed)) {
      return {
        type: 'ROOM_INVITE',
        targetId: trimmed.toUpperCase(),
        rawUrl: trimmed,
        redirectUrl: `/chat?invite=${encodeURIComponent(trimmed.toUpperCase())}`,
        bannerHint: '正在加入万物阁群聊邀请',
      };
    }
    if (/^OG-[A-Z0-9]+$/i.test(trimmed)) {
      return {
        type: 'USER_PROFILE',
        targetId: trimmed.toUpperCase(),
        rawUrl: trimmed,
        redirectUrl: `/search?q=${encodeURIComponent(trimmed.toUpperCase())}`,
        bannerHint: '正在查找万物阁角色名片',
      };
    }
    const parsed = parseQRCode(trimmed);
    if (parsed.type === 'USER_PROFILE' && parsed.targetId) {
      return {
        ...parsed,
        redirectUrl: `/persona/${parsed.targetId}`,
      };
    }
    return parsed;
  }, []);

  const handleDecodedText = useCallback(
    (decodedText: string) => {
      const now = Date.now();
      if (now - lastScannedTimeRef.current < 1400) return;
      lastScannedTimeRef.current = now;

      triggerSuccessFeedback();
      const result = resolveCustomCodeOrQR(decodedText);

      if (result.type === 'PLAIN_TEXT') {
        void stopCamera();
        setPlainResultText(String(result.payload?.text || decodedText));
        toast.success('已识别文本内容');
        return;
      }

      const typeLabelMap: Record<string, string> = {
        ROOM_INVITE: '群聊邀请码',
        USER_PROFILE: '角色名片',
        POST_DETAIL: '动态分享',
        APP_SHARE: '万物阁应用',
        EXTERNAL_URL: '网页链接',
      };
      toast.success(`识别成功：${typeLabelMap[result.type] || '万物阁二维码'}`);

      void stopCamera();
      onClose();

      const isLoggedIn = Boolean(currentUser);
      const isProtected = ['ROOM_INVITE', 'USER_PROFILE', 'POST_DETAIL'].includes(result.type);

      if (!isLoggedIn && isProtected) {
        savePendingAction(result);
        toast('此内容需要登录后查看，已为您暂存跳转意图', { icon: '🔐' });
        onRequireAuth?.(result.bannerHint);
        return;
      }

      if (result.type === 'EXTERNAL_URL' && result.rawUrl) {
        openSmartLink(result.rawUrl);
        return;
      }

      onScanSuccess?.(result);
    },
    [currentUser, onClose, onRequireAuth, onScanSuccess, resolveCustomCodeOrQR, stopCamera]
  );

  const startCameraRef = useRef<(() => Promise<void>) | null>(null);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setPlainResultText(null);

    // 1. 硬件预检：无物理摄像头设备（如部分 Android 子系统 / 台式机）直接友好降级，避免触发 WebView device 0 异常
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.enumerateDevices) {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const hasVideoInput = devices.some((d) => d.kind === 'videoinput');
        if (!hasVideoInput) {
          setIsScanning(false);
          setCameraError('当前设备未检测到可用物理摄像头，可直接切换「相册识别」或「口令输入」。');
          return;
        }
      } catch {
        // 枚举失败时继续走统一权限守卫与真实调用
      }
    }

    const perm = await ensurePermission('camera', {
      showGuideOnDenied: true,
      onRetry: () => {
        void startCameraRef.current?.();
      },
    });
    if (!perm.granted) {
      setIsScanning(false);
      setCameraError(
        perm.result.state === 'unsupported'
          ? '当前设备暂未检测到可用摄像头，可直接切换「相册识别」或「口令输入」。'
          : '未获得相机权限，请在系统或浏览器设置中允许访问摄像头，或切换「相册识别」/「口令输入」。'
      );
      return;
    }

    setIsScanning(true);

    try {
      await stopCamera();
      const containerEl = document.getElementById(scannerRegionId);
      if (!containerEl) {
        setIsScanning(false);
        return;
      }

      // 关键修复：显式关闭 Chromium 原生 BarcodeDetector，统一使用纯 JS 解码器，
      // 避免旧版/异构 GMS 环境在 bindBarcodeDetectionProvider 触发进程级崩溃。
      const qr = new Html5Qrcode(scannerRegionId, {
        verbose: false,
        useBarCodeDetectorIfSupported: false,
      });
      html5QrcodeRef.current = qr;

      await qr.start(
        { facingMode },
        {
          fps: 12,
          qrbox: (vw, vh) => {
            const minEdge = Math.min(vw, vh);
            const size = Math.max(180, Math.min(240, Math.floor(minEdge * 0.72)));
            return { width: size, height: size };
          },
          aspectRatio: 1.0,
        },
        (decodedText) => {
          handleDecodedText(decodedText);
        },
        () => {
          // ignore per-frame miss
        }
      );

      try {
        const caps = qr.getRunningTrackCameraCapabilities();
        setTorchSupported(Boolean(caps?.torchFeature()?.isSupported()));
      } catch {
        setTorchSupported(false);
      }
    } catch (err: unknown) {
      const msg = String(err instanceof Error ? `${err.name} ${err.message}` : err || '').toLowerCase();
      const isPermErr = msg.includes('permission') || msg.includes('notallowed') || msg.includes('security');
      const isMissingDevice =
        msg.includes('notfound') ||
        msg.includes('devicesnotfound') ||
        msg.includes('unknown device') ||
        msg.includes('no camera') ||
        msg.includes('overconstrained');
      const isEngineErr = msg.includes('googleplayservices') || msg.includes('barcode');

      const friendly = isPermErr
        ? '未获得相机权限，请在系统或浏览器设置中允许访问摄像头，或切换「相册识别」/「口令输入」。'
        : isEngineErr
        ? '当前设备系统扫码组件异常，已安全停止实时取景，请切换「相册识别」或「口令输入」。'
        : isMissingDevice
        ? '当前设备未检测到可用物理摄像头，可直接切换「相册识别」或「口令输入」。'
        : '实时摄像头暂时无法启动，可直接切换「相册识别」或「口令输入」。';
      setCameraError(friendly);
      setIsScanning(false);
    }
  }, [facingMode, handleDecodedText, stopCamera]);

  useEffect(() => {
    startCameraRef.current = startCamera;
  }, [startCamera]);

  useEffect(() => {
    if (!isOpen) {
      void Promise.resolve().then(() => {
        void stopCamera();
        setPlainResultText(null);
      });
      return undefined;
    }

    if (activeTab === 'camera') {
      const timer = setTimeout(() => {
        void startCamera();
      }, 220);
      return () => {
        clearTimeout(timer);
        void stopCamera();
      };
    }

    void Promise.resolve().then(() => {
      void stopCamera();
    });
    return undefined;
  }, [isOpen, activeTab, facingMode, startCamera, stopCamera]);

  const handleToggleTorch = async () => {
    const qr = html5QrcodeRef.current;
    if (!qr || !torchSupported) return;
    try {
      const caps = qr.getRunningTrackCameraCapabilities();
      const next = !torchOn;
      await caps.torchFeature().apply(next);
      setTorchOn(next);
    } catch {
      toast.error('当前设备不支持闪光灯控制');
    }
  };

  const handleAlbumFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsProcessingFile(true);
    setPlainResultText(null);

    try {
      if (!fileDecoderRef.current) {
        fileDecoderRef.current = new Html5Qrcode(fileRegionId, {
          verbose: false,
          useBarCodeDetectorIfSupported: false,
        });
      }
      const decoded = await fileDecoderRef.current.scanFile(file, false);
      if (decoded) {
        handleDecodedText(decoded);
      } else {
        toast.error('未能识别出二维码，请尝试更清晰的图片');
      }
    } catch {
      toast.error('图片中未发现有效二维码，请确认裁剪或清晰度');
    } finally {
      setIsProcessingFile(false);
      e.target.value = '';
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) {
      toast.error('请输入万物阁链接、邀请码或文本内容');
      return;
    }
    handleDecodedText(manualInput.trim());
  };

  const handleCopyPlain = async () => {
    if (!plainResultText) return;
    const ok = await copyTextWithPermission(plainResultText);
    if (ok) {
      setCopiedPlain(true);
      toast.success('已复制识别内容');
      setTimeout(() => setCopiedPlain(false), 1800);
    } else {
      toast.error('复制失败，请手动选中文本复制');
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-md p-0 sm:p-4"
      onClick={() => {
        void stopCamera();
        onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[92dvh] bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl border-t sm:border border-sky-100/90 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col text-slate-800 dark:text-slate-100"
      >
        {/* 顶栏 */}
        <div className="shrink-0 px-5 py-4 border-b border-sky-100/80 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-sky-50/80 to-cyan-50/70 dark:from-slate-900 dark:to-slate-900">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-sky-500 to-cyan-500 text-white flex items-center justify-center shadow-md shadow-sky-500/20 shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                万物阁扫一扫
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                群聊邀请 · 角色名片 · 分享链接统一识别
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              void stopCamera();
              onClose();
            }}
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-sky-100/60 dark:hover:bg-slate-800 transition shrink-0"
            aria-label="关闭扫码器"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 统一模式切换栏 */}
        <div className="shrink-0 px-4 py-2.5 bg-sky-50/50 dark:bg-slate-950/60 border-b border-sky-100/70 dark:border-slate-800 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('camera')}
            className={`flex-1 min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition ${
              activeTab === 'camera'
                ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-sm'
                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-sky-100 dark:border-slate-700 hover:bg-sky-50 dark:hover:bg-slate-700'
            }`}
          >
            <Camera className="w-4 h-4 shrink-0" />
            <span>相机扫码</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('album')}
            className={`flex-1 min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition ${
              activeTab === 'album'
                ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-sm'
                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-sky-100 dark:border-slate-700 hover:bg-sky-50 dark:hover:bg-slate-700'
            }`}
          >
            <ImageIcon className="w-4 h-4 shrink-0" />
            <span>相册解码</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('manual')}
            className={`flex-1 min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition ${
              activeTab === 'manual'
                ? 'bg-gradient-to-r from-sky-500 to-cyan-500 text-white shadow-sm'
                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-sky-100 dark:border-slate-700 hover:bg-sky-50 dark:hover:bg-slate-700'
            }`}
          >
            <Keyboard className="w-4 h-4 shrink-0" />
            <span>口令输入</span>
          </button>
        </div>

        {/* 主视口 */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 flex flex-col items-center justify-center gap-4">
          {/* 仅供图片解码用的隐藏容器 */}
          <div id={fileRegionId} className="hidden" />

          {plainResultText ? (
            <div className="w-full bg-sky-50/70 dark:bg-slate-800/80 border border-sky-200 dark:border-slate-700 rounded-2xl p-4 space-y-3">
              <p className="text-xs font-semibold text-sky-700 dark:text-sky-300">
                识别到的二维码文本内容
              </p>
              <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-sky-100 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 break-all max-h-40 overflow-y-auto">
                {plainResultText}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyPlain}
                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  {copiedPlain ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedPlain ? '已复制' : '复制内容'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlainResultText(null);
                    if (activeTab === 'camera') void startCamera();
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-white dark:bg-slate-700 border border-sky-200 dark:border-slate-600 text-xs font-semibold"
                >
                  继续扫码
                </button>
              </div>
            </div>
          ) : activeTab === 'camera' ? (
            <div className="w-full flex flex-col items-center gap-3">
              {/* 万物阁定制取景框 */}
              <div className="relative w-64 h-64 sm:w-72 sm:h-72 rounded-3xl overflow-hidden bg-slate-950 border border-sky-400/40 shadow-xl flex items-center justify-center">
                <div
                  id={scannerRegionId}
                  className="w-full h-full [&_video]:!w-full [&_video]:!h-full [&_video]:!object-cover"
                />

                {/* 四角高光准星 */}
                <div className="pointer-events-none absolute inset-3">
                  <div className="absolute top-0 left-0 w-7 h-7 border-t-[3px] border-l-[3px] border-sky-400 rounded-tl-xl" />
                  <div className="absolute top-0 right-0 w-7 h-7 border-t-[3px] border-r-[3px] border-sky-400 rounded-tr-xl" />
                  <div className="absolute bottom-0 left-0 w-7 h-7 border-b-[3px] border-l-[3px] border-cyan-400 rounded-bl-xl" />
                  <div className="absolute bottom-0 right-0 w-7 h-7 border-b-[3px] border-r-[3px] border-cyan-400 rounded-br-xl" />
                  {!cameraError && isScanning && (
                    <div className="absolute inset-x-2 h-0.5 bg-gradient-to-r from-transparent via-sky-400 to-transparent shadow-[0_0_12px_rgba(56,189,248,0.9)] animate-scan-beam" />
                  )}
                </div>

                {cameraError && (
                  <div className="absolute inset-0 bg-slate-950/92 p-5 flex flex-col items-center justify-center text-center gap-3">
                    <AlertCircle className="w-8 h-8 text-amber-400 shrink-0" />
                    <p className="text-xs text-slate-200 leading-relaxed">{cameraError}</p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void startCamera()}
                        className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 border border-slate-700"
                      >
                        重试相机
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('album')}
                        className="px-3 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 text-xs font-semibold text-white"
                      >
                        选相册图
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 相机控制按钮组 */}
              <div className="flex items-center justify-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))}
                  className="min-h-[40px] px-3.5 rounded-xl bg-sky-50 dark:bg-slate-800 border border-sky-100 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 hover:bg-sky-100/70 transition"
                >
                  <SwitchCamera className="w-4 h-4 text-sky-500" />
                  <span>{facingMode === 'environment' ? '切换前置' : '切换后置'}</span>
                </button>

                {torchSupported && (
                  <button
                    type="button"
                    onClick={handleToggleTorch}
                    className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition ${
                      torchOn
                        ? 'bg-amber-500 text-white border-amber-500'
                        : 'bg-sky-50 dark:bg-slate-800 border-sky-100 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <Flashlight className="w-4 h-4" />
                    <span>{torchOn ? '关闭手电筒' : '开启手电筒'}</span>
                  </button>
                )}
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400 text-center">
                将万物阁二维码放入框内即可自动完成识别
              </p>
            </div>
          ) : activeTab === 'album' ? (
            <div className="w-full border-2 border-dashed border-sky-300/80 dark:border-slate-700 rounded-3xl p-6 bg-sky-50/40 dark:bg-slate-800/40 text-center flex flex-col items-center gap-4">
              <div className="w-16 h-16 rounded-2xl bg-sky-100 dark:bg-sky-900/30 text-sky-500 flex items-center justify-center">
                <ImageIcon className="w-8 h-8" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                  从本地相册 / 截图导入二维码
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  支持手机相册图片、桌面截图或好友发来的卡片图
                </p>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleAlbumFileSelect}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => {
                  void ensurePermission('storage', {
                    showGuideOnDenied: true,
                    onRetry: () => fileInputRef.current?.click(),
                  }).then((perm) => {
                    if (perm.granted) {
                      fileInputRef.current?.click();
                    }
                  });
                }}
                disabled={isProcessingFile}
                className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 hover:brightness-105 text-white text-xs font-semibold shadow-md shadow-sky-500/20 flex items-center justify-center gap-2 transition disabled:opacity-60"
              >
                {isProcessingFile ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>正在解析二维码...</span>
                  </>
                ) : (
                  <>
                    <ImageIcon className="w-4 h-4" />
                    <span>选择图片并识别</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <form onSubmit={handleManualSubmit} className="w-full space-y-3">
              <div className="p-4 rounded-2xl bg-sky-50/60 dark:bg-slate-800/50 border border-sky-100 dark:border-slate-700 space-y-2.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  输入万物阁二维码链接 / 群邀请码 / 角色好友码
                </label>
                <input
                  type="text"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder="例如：RM-XXXXXX、OG-XXXXXX 或 https://..."
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-sky-200 dark:border-slate-700 text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  适合电脑无摄像头场景或直接粘贴好友发来的万物阁口令
                </p>
              </div>
              <button
                type="submit"
                className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-md shadow-sky-500/20"
              >
                <span>立即解析并前往</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
