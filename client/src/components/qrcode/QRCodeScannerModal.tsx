// client/src/components/qrcode/QRCodeScannerModal.tsx
import React, { useEffect, useState, useRef, useCallback } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { 
  X, 
  Camera, 
  Image as ImageIcon, 
  Sparkles, 
  Zap, 
  AlertCircle, 
  RefreshCw,
  ExternalLink,
  Lock
} from 'lucide-react';
import { parseQRCode, type QRParseResult } from '../../utils/qrProtocol';
import { savePendingAction } from '../../utils/pendingActionHelper';
import { openSmartLink } from '../../utils/openSmartLink';
import toast from 'react-hot-toast';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  currentUser?: any;
  onScanSuccess?: (result: QRParseResult) => void;
  onRequireAuth?: (hint?: string) => void;
}

export const QRCodeScannerModal: React.FC<Props> = ({
  isOpen,
  onClose,
  currentUser,
  onScanSuccess,
  onRequireAuth
}) => {
  const [activeTab, setActiveTab] = useState<'camera' | 'album'>('camera');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [isProcessingFile, setIsProcessingFile] = useState(false);

  const html5QrcodeRef = useRef<Html5Qrcode | null>(null);
  const scannerRegionId = 'qr-code-reader-view';
  const lastScannedTimeRef = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 1. 成功音效与震动
  const triggerSuccessFeedback = () => {
    try {
      if (typeof window !== 'undefined' && 'navigator' in window && navigator.vibrate) {
        navigator.vibrate([100, 50, 100]);
      }
      const audio = new Audio('https://cdn.pixabay.com/download/audio/2022/03/15/audio_18021a8d0f.mp3');
      audio.volume = 0.6;
      audio.play().catch(() => {});
    } catch {
      // ignore
    }
  };

  // 2. 核心扫码处理逻辑（含 1500ms 防抖）
  const handleDecodedText = useCallback((decodedText: string) => {
    const now = Date.now();
    if (now - lastScannedTimeRef.current < 1500) {
      return; // 防抖锁定
    }
    lastScannedTimeRef.current = now;

    triggerSuccessFeedback();
    const result = parseQRCode(decodedText);
    toast.success(`🎉 扫码成功：${result.type}`);

    // 关闭扫码框
    onClose();

    // 判断未登录拦截逻辑
    const isLoggedIn = !!currentUser;
    const isProtectedAction = [
      'ROOM_INVITE', 
      'USER_PROFILE', 
      'WEDDING_HALL', 
      'POST_DETAIL'
    ].includes(result.type);

    if (!isLoggedIn && isProtectedAction) {
      // 保存未登录意图并跳转登录
      savePendingAction(result);
      toast('🔒 此操作需要登录，登录后将自动为您处理！', { icon: '🔐' });
      if (onRequireAuth) {
        onRequireAuth(result.bannerHint);
      }
      return;
    }

    // 外部链接一律由智能外链浏览器处理
    if (result.type === 'EXTERNAL_URL' && result.rawUrl) {
      openSmartLink(result.rawUrl, '万物阁·外链浏览器');
      return;
    }

    // 回调通知父组件处理导航
    if (onScanSuccess) {
      onScanSuccess(result);
    }
  }, [currentUser, onClose, onRequireAuth, onScanSuccess]);

  // 3. 初始化摄像头扫码
  const startCamera = useCallback(async () => {
    setCameraError(null);
    setIsScanning(true);

    try {
      if (!html5QrcodeRef.current) {
        html5QrcodeRef.current = new Html5Qrcode(scannerRegionId);
      }

      await html5QrcodeRef.current.start(
        { facingMode: 'environment' }, // 优先后置摄像头
        {
          fps: 10,
          qrbox: { width: 220, height: 220 },
          aspectRatio: 1.0
        },
        (decodedText) => {
          handleDecodedText(decodedText);
        },
        () => {
          // ignore frame decode fail
        }
      );
    } catch (err: any) {
      console.warn('⚠️ [QRScanner] 无法开启相机:', err);
      setCameraError('无法读取摄像头。请开启浏览器相机权限，或直接从相册选择二维码图片。');
      setIsScanning(false);
      setActiveTab('album'); // 自动平滑切换到相册导入模式
    }
  }, [handleDecodedText]);

  // 4. 停止摄像头
  const stopCamera = useCallback(async () => {
    if (html5QrcodeRef.current && html5QrcodeRef.current.isScanning) {
      try {
        await html5QrcodeRef.current.stop();
        html5QrcodeRef.current.clear();
      } catch (err) {
        console.warn('⚠️ [QRScanner] 停止相机失败:', err);
      }
    }
    setIsScanning(false);
  }, []);

  useEffect(() => {
    if (isOpen && activeTab === 'camera') {
      const timer = setTimeout(() => {
        startCamera();
      }, 300);
      return () => {
        clearTimeout(timer);
        stopCamera();
      };
    } else {
      stopCamera();
    }
  }, [isOpen, activeTab, startCamera, stopCamera]);

  // 5. 从相册选择图片二维码识别
  const handleAlbumFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsProcessingFile(true);
    try {
      if (!html5QrcodeRef.current) {
        html5QrcodeRef.current = new Html5Qrcode(scannerRegionId);
      }

      const res = await html5QrcodeRef.current.scanFileV2(file, true);
      if (res && res.decodedText) {
        handleDecodedText(res.decodedText);
      } else {
        toast.error('未能成功识别图片中的二维码，请换一张清晰图片');
      }
    } catch (err) {
      toast.error('图片解码失败，请确认选择的是有效二维码图片');
    } finally {
      setIsProcessingFile(false);
      if (e.target) e.target.value = '';
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/85 backdrop-blur-md animate-fadeIn p-0 sm:p-4">
      {/* 📱 移动端 Bottom Sheet (90vh) / 💻 Desktop 居中高颜弹窗 */}
      <div className="w-full max-w-md h-[90vh] sm:h-auto bg-slate-900 border-t sm:border border-slate-700/60 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col text-white">
        
        {/* Modal 顶栏 */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-900">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-purple-500/20 border border-purple-500/40 text-purple-300">
              <Zap className="w-4 h-4 animate-pulse" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100 flex items-center gap-1.5">
                万物阁·智能二维码扫码器
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              </h3>
              <p className="text-[11px] text-slate-400">
                支持识别好友名片、群聊邀请、婚礼喜帖与外部网页
              </p>
            </div>
          </div>

          <button
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 模式切换器 */}
        <div className="px-4 py-2.5 bg-slate-950 border-b border-slate-800 flex items-center justify-center gap-3">
          <button
            onClick={() => setActiveTab('camera')}
            className={`flex-1 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
              activeTab === 'camera'
                ? 'bg-purple-600 text-white shadow-md'
                : 'bg-slate-800 text-slate-400 hover:bg-slate-750'
            }`}
          >
            <Camera className="w-4 h-4" />
            <span>摄像头扫描</span>
          </button>

          <button
            onClick={() => {
              stopCamera();
              setActiveTab('album');
            }}
            className={`flex-1 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
              activeTab === 'album'
                ? 'bg-purple-600 text-white shadow-md'
                : 'bg-slate-800 text-slate-400 hover:bg-slate-750'
            }`}
          >
            <ImageIcon className="w-4 h-4" />
            <span>相册图片导入</span>
          </button>
        </div>

        {/* 扫码核心 Viewport */}
        <div className="flex-1 p-6 flex flex-col items-center justify-center relative overflow-hidden bg-slate-950">
          
          {/* 隐藏的 HTML5 Scanner 解码 Node */}
          <div id={scannerRegionId} className="w-full max-w-[280px] rounded-2xl overflow-hidden hidden" />

          {activeTab === 'camera' ? (
            <div className="relative w-64 h-64 border-2 border-purple-500/50 rounded-3xl overflow-hidden flex items-center justify-center shadow-2xl bg-black">
              {/* 扫码光束动画 */}
              <div className="absolute inset-0 bg-gradient-to-b from-purple-500/0 via-purple-500/20 to-purple-500/0 animate-scan-beam" />

              {/* 四角对焦框装饰 */}
              <div className="absolute top-2 left-2 w-6 h-6 border-t-2 border-l-2 border-purple-400 rounded-tl-xl" />
              <div className="absolute top-2 right-2 w-6 h-6 border-t-2 border-r-2 border-purple-400 rounded-tr-xl" />
              <div className="absolute bottom-2 left-2 w-6 h-6 border-b-2 border-l-2 border-purple-400 rounded-bl-xl" />
              <div className="absolute bottom-2 right-2 w-6 h-6 border-b-2 border-r-2 border-purple-400 rounded-br-xl" />

              {cameraError ? (
                <div className="p-4 text-center space-y-3 z-10 bg-slate-900/90 rounded-2xl border border-rose-500/30">
                  <AlertCircle className="w-8 h-8 text-rose-400 mx-auto" />
                  <p className="text-xs text-rose-200 leading-relaxed">{cameraError}</p>
                  <button
                    onClick={() => setActiveTab('album')}
                    className="px-4 py-2 text-xs font-bold rounded-xl bg-purple-600 text-white shadow-md hover:bg-purple-500"
                  >
                    切换从相册导入
                  </button>
                </div>
              ) : (
                <div className="text-center z-10 pointer-events-none">
                  <Zap className="w-8 h-8 text-purple-400 animate-bounce mx-auto mb-2" />
                  <p className="text-xs text-purple-200 font-semibold">将二维码放入框内即可识别</p>
                </div>
              )}
            </div>
          ) : (
            /* 相册选择模式 */
            <div className="w-full max-w-xs flex flex-col items-center justify-center border-2 border-dashed border-purple-500/40 rounded-3xl p-8 bg-slate-900/50 text-center space-y-4">
              <div className="w-16 h-16 rounded-full bg-purple-500/20 border border-purple-500/40 flex items-center justify-center text-purple-300">
                <ImageIcon className="w-8 h-8" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-200">选择相册中的二维码图片</h4>
                <p className="text-xs text-slate-400 mt-1">支持系统截图、微信分享图或下载的卡片图片</p>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleAlbumFileSelect}
                className="hidden"
              />

              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={isProcessingFile}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white text-xs font-bold shadow-lg shadow-purple-600/30 hover:brightness-110 active:scale-95 transition-all flex items-center justify-center gap-2"
              >
                {isProcessingFile ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>图片解析中...</span>
                  </>
                ) : (
                  <>
                    <ImageIcon className="w-4 h-4" />
                    <span>从手机相册选择</span>
                  </>
                )}
              </button>
            </div>
          )}

          <p className="mt-6 text-[11px] text-slate-500 text-center">
            🔒 未登录用户扫码解析后的私密功能将自动提示登录并智能暂存
          </p>
        </div>

      </div>
    </div>
  );
};
