// client/src/components/wedding/WeddingHallModal.tsx
import React, { useEffect, useState, useRef, useCallback } from 'react';
import confetti from 'canvas-confetti';
import { 
  Heart, 
  Sparkles, 
  Music, 
  Volume2, 
  VolumeX, 
  PenTool, 
  QrCode, 
  Gift, 
  X, 
  Plus, 
  Flame, 
  Camera, 
  MessageSquare,
  Award
} from 'lucide-react';
import { weddingApi, type WeddingData, type BlessingItem, type GuestBookEntry, type PhotoItem } from '../../services/weddingApi';
import { WeddingAlbumSwiper } from './WeddingAlbumSwiper';
import { GuestSignatureModal } from './GuestSignatureModal';
import { WeddingInviteQRCode } from './WeddingInviteQRCode';
import { WeddingCeremonyStage } from './WeddingCeremonyStage';
import { BlessingWall } from './BlessingWall';
import { getSocket } from '../../services/socket';
import toast from 'react-hot-toast';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  currentUser?: any;
}

export const WeddingHallModal: React.FC<Props> = ({ isOpen, onClose, currentUser }) => {
  const [wedding, setWedding] = useState<WeddingData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'ceremony' | 'album' | 'guestbook' | 'blessings'>('ceremony');

  // 音效与音乐
  const [isPlayingBgm, setIsPlayingBgm] = useState(false);
  const bgmRef = useRef<HTMLAudioElement | null>(null);

  // 弹窗状态
  const [showSignatureModal, setShowSignatureModal] = useState(false);
  const [showInviteQRCode, setShowInviteQRCode] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // 创建婚礼表单
  const [groomName, setGroomName] = useState('');
  const [brideName, setBrideName] = useState('');
  const [weddingTitle, setWeddingTitle] = useState('盛大世纪婚礼');

  // 用户钻石
  const [userDiamonds, setUserDiamonds] = useState<number>(currentUser?.diamonds || 100);

  // 避免无限轮询并支持 Socket 实时监听
  const fetchWeddingData = useCallback(async () => {
    try {
      setIsLoading(true);
      const data = await weddingApi.getWeddingDetail('latest');
      setWedding(data);
    } catch (err) {
      console.warn('⚡ [WeddingHallModal] 加载婚礼数据失败:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      fetchWeddingData();
    } else {
      if (bgmRef.current) {
        bgmRef.current.pause();
        setIsPlayingBgm(false);
      }
    }
  }, [isOpen, fetchWeddingData]);

  // Socket.IO 实时同步监听
  useEffect(() => {
    if (!isOpen) return;

    const socket = getSocket();
    if (!socket) return;

    const handleStageChanged = (data: { stage: string }) => {
      setWedding(prev => prev ? { ...prev, ceremonyStage: data.stage as any } : null);
      toast.success(`🎉 婚礼仪式推进到：${data.stage}`);
      
      // 触发花瓣礼炮
      confetti({
        particleCount: 100,
        spread: 70,
        origin: { y: 0.6 }
      });
    };

    const handleCandyBurst = (data: { message?: string }) => {
      toast.success(data.message || '🍬 新人天降喜糖！快抢好运喜气！', { duration: 5000 });
      confetti({
        particleCount: 180,
        spread: 100,
        origin: { y: 0.5 },
        colors: ['#ec4899', '#f43f5e', '#fbbf24', '#a855f7']
      });
      fetchWeddingData();
    };

    const handleNewBlessing = (data: { blessing: BlessingItem }) => {
      setWedding(prev => {
        if (!prev) return null;
        return {
          ...prev,
          blessings: [data.blessing, ...prev.blessings]
        };
      });
    };

    const handleGuestSigned = (data: { entry: GuestBookEntry }) => {
      setWedding(prev => {
        if (!prev) return null;
        return {
          ...prev,
          guestBook: [data.entry, ...prev.guestBook]
        };
      });
      toast.success(`✍️ 嘉宾 ${data.entry.name} 已于婚礼名册盖章落款！`);
    };

    socket.on('wedding:stage-changed', handleStageChanged);
    socket.on('wedding:candy-burst', handleCandyBurst);
    socket.on('wedding:new-blessing', handleNewBlessing);
    socket.on('wedding:guest-signed', handleGuestSigned);

    return () => {
      socket.off('wedding:stage-changed', handleStageChanged);
      socket.off('wedding:candy-burst', handleCandyBurst);
      socket.off('wedding:new-blessing', handleNewBlessing);
      socket.off('wedding:guest-signed', handleGuestSigned);
    };
  }, [isOpen, fetchWeddingData]);

  // BGM 控制
  const toggleBgm = () => {
    if (!bgmRef.current) {
      bgmRef.current = new Audio(wedding?.bgmUrl || 'https://cdn.pixabay.com/download/audio/2022/05/27/audio_1808fbf07a.mp3');
      bgmRef.current.loop = true;
    }

    if (isPlayingBgm) {
      bgmRef.current.pause();
      setIsPlayingBgm(false);
    } else {
      bgmRef.current.play().then(() => {
        setIsPlayingBgm(true);
      }).catch(() => {
        toast.error('音频播放失败，请点击页面允许播放');
      });
    }
  };

  // 撒喜糖
  const handleDropCandy = async () => {
    if (!wedding) return;
    const res = await weddingApi.dropCandy({
      weddingId: wedding._id,
      totalCount: 30,
      totalDiamonds: 300
    });
    if (res.success) {
      toast.success('🍬 成功启动喜糖大礼！全场嘉宾开始抢喜糖！');
    } else {
      toast.error(res.message || '操作失败');
    }
  };

  // 抢喜糖
  // 确认就绪事件
  const handleConfirmStart = async () => {
    if (!wedding) return;
    const res = await weddingApi.confirmStart(wedding._id);
    if (res.success) {
      if (res.wedding) {
        setWedding(res.wedding);
      }
      if (res.bothConfirmed) {
        toast.success('🎉 两位新人已全部就绪！世纪婚礼正式开场！');
        confetti({ particleCount: 200, spread: 100 });
      } else {
        toast.success(res.message || '已点亮就绪！等待另一半确认...');
      }
      fetchWeddingData();
    } else {
      toast.error(res.message || '确认失败');
    }
  };

  const handleClaimCandy = async () => {
    if (!wedding) return;
    const res = await weddingApi.claimCandy(wedding._id);
    if (res.success) {
      toast.success(`🎉 ${res.message}`);
      if (res.remainingDiamonds !== undefined) {
        setUserDiamonds(res.remainingDiamonds);
      }
      fetchWeddingData();
    } else {
      toast.error(res.message || '抢喜糖未成功');
    }
  };

  // 创建婚礼事件
  const handleCreateWeddingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await weddingApi.createWedding({
      title: weddingTitle || '盛大世纪婚礼',
      groomId: currentUser?._id,
      brideId: currentUser?._id
    });

    if (res.success && res.wedding) {
      setWedding(res.wedding);
      setShowCreateModal(false);
      toast.success('恭喜新人！盛大婚礼成功拉开序幕！');
      confetti({ particleCount: 150, spread: 80 });
    } else {
      toast.error(res.message || '创建婚礼失败');
    }
  };

  if (!isOpen) return null;

  const groomInfo = wedding?.groom || { displayName: '新郎', username: 'Groom' };
  const brideInfo = wedding?.bride || { displayName: '新娘', username: 'Bride' };
  const isCoupleOrAdmin = currentUser && (
    currentUser.role === 'admin' ||
    currentUser.role === 'super_admin' ||
    currentUser._id === wedding?.groom?._id ||
    currentUser._id === wedding?.bride?._id
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-lg animate-fadeIn overflow-hidden">
      {/* 3端响应式自适应主卡片 */}
      <div className="w-full h-full md:h-[92vh] md:max-w-6xl md:rounded-3xl bg-gradient-to-b from-rose-950/90 via-slate-900/95 to-slate-950 border border-pink-500/40 shadow-2xl flex flex-col overflow-hidden relative text-white">
        
        {/* 1. 顶栏: 新人信息与浪漫控制区 */}
        <div className="px-4 py-3 bg-slate-900/80 border-b border-pink-500/30 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex items-center -space-x-3">
              <div className="w-10 h-10 rounded-full border-2 border-pink-400 overflow-hidden bg-pink-900 shadow-md">
                <img src={groomInfo.avatar || 'https://api.dicebear.com/7.x/bottts/svg?seed=groom'} alt="" className="w-full h-full object-cover" />
              </div>
              <div className="w-10 h-10 rounded-full border-2 border-rose-400 overflow-hidden bg-rose-900 shadow-md">
                <img src={brideInfo.avatar || 'https://api.dicebear.com/7.x/bottts/svg?seed=bride'} alt="" className="w-full h-full object-cover" />
              </div>
            </div>

            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-pink-300 via-rose-200 to-amber-200 flex items-center gap-1.5">
                {wedding?.weddingTitle || wedding?.title || '万物阁·婚礼殿堂'}
                <Heart className="w-4 h-4 text-pink-500 fill-pink-500 animate-pulse" />
              </h2>
              <p className="text-[11px] text-pink-200/80">
                佳偶: {groomInfo.displayName || groomInfo.username} ❤️ {brideInfo.displayName || brideInfo.username}
              </p>
            </div>
          </div>

          {/* 快捷操作区 */}
          <div className="flex items-center gap-2">
            <button
              onClick={toggleBgm}
              className={`p-2 rounded-full border transition-all ${
                isPlayingBgm
                  ? 'bg-pink-500/30 border-pink-400 text-pink-300 animate-spin-slow'
                  : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'
              }`}
              title="切换背景音乐"
            >
              {isPlayingBgm ? <Volume2 className="w-4 h-4 text-pink-400" /> : <VolumeX className="w-4 h-4" />}
            </button>

            <button
              onClick={() => setShowInviteQRCode(true)}
              className="p-2 rounded-full bg-slate-800 border border-slate-700 text-pink-300 hover:bg-slate-700 active:scale-95"
              title="生成电子喜帖二维码"
            >
              <QrCode className="w-4 h-4" />
            </button>

            <button
              onClick={() => setShowSignatureModal(true)}
              className="hidden sm:flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-full bg-pink-500/20 border border-pink-500/40 text-pink-300 hover:bg-pink-500/30 active:scale-95 transition-all"
            >
              <PenTool className="w-3.5 h-3.5" />
              手写签到
            </button>

            {!wedding && (
              <button
                onClick={() => setShowCreateModal(true)}
                className="px-3 py-1.5 text-xs font-bold rounded-full bg-gradient-to-r from-pink-500 to-rose-500 text-white shadow-md hover:scale-105 active:scale-95"
              >
                <Plus className="w-3.5 h-3.5 inline mr-1" />
                举办新婚礼
              </button>
            )}

            <button
              onClick={onClose}
              className="p-2 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 2. 主体区 (根据 3 端响应式渲染不同架构) */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5">
          {isLoading ? (
            <div className="h-full flex flex-col items-center justify-center text-pink-300">
              <Sparkles className="w-10 h-10 animate-spin mb-2" />
              <p className="text-sm">正在布设婚礼圣殿...</p>
            </div>
          ) : !wedding ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-6">
              <div className="w-20 h-20 rounded-full bg-pink-500/20 border-2 border-pink-500/40 flex items-center justify-center text-pink-400 mb-4 animate-bounce">
                <Heart className="w-10 h-10 fill-pink-500" />
              </div>
              <h3 className="text-xl font-extrabold text-pink-200 mb-2">当前没有进行中的婚礼殿堂</h3>
              <p className="text-xs text-slate-400 max-w-sm mb-6">
                您可以与意中人举办浪漫的结婚典礼，或邀请全场嘉宾亲友共赴婚宴盛会！
              </p>
              <button
                onClick={() => setShowCreateModal(true)}
                className="px-6 py-2.5 text-xs font-bold rounded-full bg-gradient-to-r from-pink-500 to-rose-500 text-white shadow-xl shadow-pink-500/30 hover:scale-105 active:scale-95 transition-all"
              >
                开启世纪婚礼大典
              </button>
            </div>
          ) : (
            <>
              {/* 📱 移动端导航 Tabs (< 768px 显示，Tablet/Desktop 侧重 2/3 列) */}
              <div className="flex md:hidden items-center justify-around bg-slate-900/90 border border-pink-500/30 rounded-xl p-1 mb-4">
                <button
                  onClick={() => setActiveTab('ceremony')}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-lg text-center ${activeTab === 'ceremony' ? 'bg-pink-500 text-white' : 'text-slate-400'}`}
                >
                  婚礼舞台
                </button>
                <button
                  onClick={() => setActiveTab('album')}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-lg text-center ${activeTab === 'album' ? 'bg-pink-500 text-white' : 'text-slate-400'}`}
                >
                  甜蜜相册
                </button>
                <button
                  onClick={() => setActiveTab('blessings')}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-lg text-center ${activeTab === 'blessings' ? 'bg-pink-500 text-white' : 'text-slate-400'}`}
                >
                  弹幕祝福
                </button>
                <button
                  onClick={() => setActiveTab('guestbook')}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-lg text-center ${activeTab === 'guestbook' ? 'bg-pink-500 text-white' : 'text-slate-400'}`}
                >
                  签到名册
                </button>
              </div>

              {/* 💻/📲 2列/3列 分屏自适应布局 */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-5 h-full">
                {/* 左列 / 主舞台 (Mobile 响应 activeTab) */}
                <div className={`md:col-span-7 lg:col-span-7 space-y-5 ${activeTab === 'ceremony' || activeTab === 'album' ? 'block' : 'hidden md:block'}`}>
                  {/* 婚礼阶段舞台 */}
                  <WeddingCeremonyStage
                    weddingId={wedding._id}
                    stage={wedding.ceremonyStage}
                    groomConfirmed={wedding.groomConfirmed}
                    brideConfirmed={wedding.brideConfirmed}
                    groomName={groomInfo.displayName || groomInfo.username}
                    brideName={brideInfo.displayName || brideInfo.username}
                    isGroomOrBride={!!currentUser && (currentUser._id === wedding.groom?._id || currentUser._id === wedding.bride?._id)}
                    weddingDate={wedding.scheduledTime || wedding.weddingDate}
                    customVows={wedding.customVows || wedding.vows}
                    isCoupleOrAdmin={isCoupleOrAdmin}
                    onDropCandyClick={handleClaimCandy}
                    onStageChanged={stage => setWedding(prev => prev ? { ...prev, ceremonyStage: stage as any } : null)}
                    onConfirmStartClick={handleConfirmStart}
                  />

                  {/* 甜蜜相册 Swiper */}
                  <div className="bg-slate-900/60 border border-pink-500/20 rounded-2xl p-2 backdrop-blur-md">
                    <WeddingAlbumSwiper
                      weddingId={wedding._id}
                      photos={wedding.photos}
                      onPhotosUpdated={photos => setWedding(prev => prev ? { ...prev, photos } : null)}
                    />
                  </div>
                </div>

                {/* 右列 / 祝福墙与手写名册 */}
                <div className={`md:col-span-5 lg:col-span-5 space-y-5 ${activeTab === 'blessings' || activeTab === 'guestbook' ? 'block' : 'hidden md:block'}`}>
                  {/* 实时弹幕祝福墙 */}
                  <BlessingWall
                    weddingId={wedding._id}
                    blessings={wedding.blessings || []}
                    onBlessingAdded={b => setWedding(prev => prev ? { ...prev, blessings: [b, ...prev.blessings] } : null)}
                    userDiamonds={userDiamonds}
                    onDiamondsUpdated={setUserDiamonds}
                  />

                  {/* 嘉宾手写签到簿记录缩略展示 */}
                  <div className="bg-slate-900/80 border border-pink-500/30 rounded-2xl p-4 backdrop-blur-md text-white">
                    <div className="flex items-center justify-between mb-3">
                      <h4 className="text-xs font-bold text-pink-300 flex items-center gap-1.5">
                        <PenTool className="w-3.5 h-3.5 text-pink-400" />
                        电子签名簿 ({wedding.guestBook?.length || 0} 宾客)
                      </h4>
                      <button
                        onClick={() => setShowSignatureModal(true)}
                        className="text-xs text-pink-400 hover:text-pink-300 font-semibold underline active:scale-95"
                      >
                        我要签到
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2 max-h-36 overflow-y-auto scrollbar-thin">
                      {(wedding.guestBook || []).slice(0, 6).map((g, idx) => (
                        <div key={idx} className="bg-slate-800/80 border border-pink-500/20 rounded-xl p-2 text-center">
                          <p className="text-[11px] font-bold text-pink-200 truncate">{g.name}</p>
                          {g.signatureImg ? (
                            <img src={g.signatureImg} alt="签名" className="h-6 mx-auto object-contain my-1 invert opacity-90" />
                          ) : (
                            <p className="text-[10px] text-slate-400 italic line-clamp-1">已亲笔落款</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* 📱 移动端底栏 (喜糖/手写快捷键) */}
        {wedding && (
          <div className="md:hidden px-4 py-2.5 bg-slate-900 border-t border-pink-500/30 flex items-center justify-between shrink-0">
            <button
              onClick={handleClaimCandy}
              className="flex-1 mr-2 py-2 text-xs font-bold rounded-xl bg-gradient-to-r from-amber-400 to-pink-500 text-white shadow-md active:scale-95 text-center flex items-center justify-center gap-1"
            >
              <Flame className="w-3.5 h-3.5 text-amber-200 fill-amber-200" />
              抢喜糖红包
            </button>
            <button
              onClick={() => setShowSignatureModal(true)}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-pink-500/20 border border-pink-500/40 text-pink-300 active:scale-95"
            >
              手写签到
            </button>
          </div>
        )}
      </div>

      {/* 弹窗组件 */}
      {wedding && (
        <>
          <GuestSignatureModal
            weddingId={wedding._id}
            isOpen={showSignatureModal}
            onClose={() => setShowSignatureModal(false)}
            onSignedSuccess={entry => {
              setWedding(prev => prev ? { ...prev, guestBook: [entry, ...prev.guestBook] } : null);
            }}
          />

          <WeddingInviteQRCode
            weddingId={wedding._id}
            groomName={groomInfo.displayName || '新郎'}
            brideName={brideInfo.displayName || '新娘'}
            isOpen={showInviteQRCode}
            onClose={() => setShowInviteQRCode(false)}
          />
        </>
      )}

      {/* 创建婚礼 Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fadeIn">
          <div className="w-full max-w-md bg-slate-900 border border-pink-500/40 rounded-2xl p-6 shadow-2xl text-white relative">
            <button
              onClick={() => setShowCreateModal(false)}
              className="absolute top-4 right-4 text-slate-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 className="text-lg font-bold text-pink-300 mb-4 flex items-center gap-2">
              <Heart className="w-5 h-5 text-pink-500 fill-pink-500" />
              举办世纪婚礼结缘
            </h3>

            <form onSubmit={handleCreateWeddingSubmit} className="space-y-4">
              <div>
                <label className="block text-xs text-slate-300 mb-1">婚礼大殿主题名称</label>
                <input
                  type="text"
                  placeholder="如：三生三世·盛大婚礼"
                  value={weddingTitle}
                  onChange={e => setWeddingTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-800 border border-slate-700 text-white focus:outline-none focus:border-pink-500"
                  required
                />
              </div>

              <p className="text-[11px] text-pink-200/80 bg-pink-500/10 p-2.5 rounded-xl border border-pink-500/20">
                ✨ 婚礼启动后全台将同步开启花瓣粒子与祝福大厅，可邀请亲友嘉宾共享喜气！
              </p>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-xs font-medium rounded-xl bg-slate-800 text-slate-300 hover:bg-slate-700"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-bold rounded-xl bg-gradient-to-r from-pink-500 to-rose-500 text-white shadow-lg hover:brightness-110 active:scale-95"
                >
                  敲响婚礼钟声
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
