import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppData } from '../../contexts/AppDataContext';
import AvatarFrame from '../../components/common/AvatarFrame';
import SmartBackButton from '../../components/common/SmartBackButton';

const getFrameNameFromUrl = (url: any): string | null => {
  if (!url) return null;
  let urlStr = '';
  if (typeof url === 'string') {
    urlStr = url;
  } else if (typeof url === 'object') {
    urlStr = url.image || url.name || '';
  }
  if (!urlStr || typeof urlStr !== 'string') return null;
  if (urlStr.includes('/') || urlStr.includes('http')) {
    return urlStr;
  }
  return urlStr.toLowerCase();
};
import { voiceApi, type VoiceRoom } from '../../services/api';
import { 
  Mic, 
  Plus, 
  MessageSquare, 
  Music, 
  Gamepad2, 
  BookOpen, 
  Sparkles, 
  Users, 
  ChevronRight, 
  Lock, 
  Globe,
  Loader2,
  Settings
} from 'lucide-react';
import toast from 'react-hot-toast';

export const VoiceRooms: React.FC = () => {
  const navigate = useNavigate();
  const { currentPersona, userInfo } = useAppData();
  const [rooms, setRooms] = useState<VoiceRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  
  // 表单状态
  const [roomName, setRoomName] = useState('');
  const [roomDesc, setRoomDesc] = useState('');
  const [category, setCategory] = useState<'chat' | 'music' | 'game' | 'study' | 'rp'>('chat');
  const [isPublic, setIsPublic] = useState(true);
  const [creating, setCreating] = useState(false);

  // 获取激活的语音房
  const fetchRooms = async () => {
    try {
      setLoading(true);
      const data = await voiceApi.getRooms();
      setRooms(data);
    } catch (err: any) {
      console.error('获取语音房列表失败:', err);
      toast.error('获取语音房间列表失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRooms();
  }, []);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPersona) {
      toast.error('您必须先选择或创建一个角色才能创建语音房');
      return;
    }
    if (!roomName.trim()) {
      toast.error('房间名称不能为空');
      return;
    }

    try {
      setCreating(true);
      const newRoom = await voiceApi.createRoom({
        name: roomName.trim(),
        description: roomDesc.trim(),
        category,
        isPublic
      });
      toast.success('🎉 语音房创建成功！');
      setIsCreateModalOpen(false);
      // 清空表单
      setRoomName('');
      setRoomDesc('');
      setCategory('chat');
      setIsPublic(true);
      
      // 进入新房间
      navigate(`/voice-room/${newRoom._id}`);
    } catch (err: any) {
      console.error('创建语音房出错:', err);
      toast.error(err.message || '创建语音房失败');
    } finally {
      setCreating(false);
    }
  };

  const getCategoryIcon = (cat: string) => {
    switch (cat) {
      case 'music': return <Music className="w-4 h-4" />;
      case 'game': return <Gamepad2 className="w-4 h-4" />;
      case 'study': return <BookOpen className="w-4 h-4" />;
      case 'rp': return <Sparkles className="w-4 h-4" />;
      default: return <MessageSquare className="w-4 h-4" />;
    }
  };

  const getCategoryLabel = (cat: string) => {
    switch (cat) {
      case 'music': return '音乐会';
      case 'game': return '开黑房';
      case 'study': return '自习室';
      case 'rp': return '语C房';
      default: return '聊天闲谈';
    }
  };

  return (
    <div className="min-h-screen text-white bg-gradient-to-b from-slate-900 via-purple-950 to-slate-900 pb-24 relative overflow-hidden">
      {/* 梦幻星尘背景效果 */}
      <div className="absolute top-[-20%] left-[-10%] w-[600px] h-[600px] rounded-full bg-purple-600/20 blur-[140px] pointer-events-none" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[700px] h-[700px] rounded-full bg-pink-600/20 blur-[150px] pointer-events-none" />
      <div className="absolute top-[30%] right-[20%] w-[400px] h-[400px] rounded-full bg-indigo-600/15 blur-[120px] pointer-events-none" />

      {/* 顶部标题栏 */}
      <header className="sticky top-0 z-10 backdrop-blur-md bg-black/30 border-b border-white/5 px-4 py-4 sm:px-6">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <SmartBackButton
              fallback="/chat"
              variant="glass"
              className="!rounded-full !bg-transparent !border-transparent hover:!bg-white/10"
              iconClassName="w-5 h-5 text-zinc-300"
              title="返回"
              ariaLabel="返回"
            />
            <div className="flex items-center gap-2">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-violet-600 to-fuchsia-600 flex items-center justify-center shadow-lg shadow-violet-500/20">
                <Mic className="w-5 h-5 text-white" />
              </div>
              <div>
                <h1 className="text-xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-violet-200 to-fuchsia-300">
                  星海语音房
                </h1>
                <p className="text-xs text-zinc-400">允许多人上座，开麦畅快倾听与交流</p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {currentPersona && (
              <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/5 border border-white/10 text-xs text-zinc-300">
                <div className="w-6 h-6 flex items-center justify-center">
                  <AvatarFrame
                    avatarUrl={currentPersona.avatar || ''}
                    frameName={getFrameNameFromUrl(currentPersona.avatarFrame || currentPersona.equipped?.avatarFrame)}
                    size="sm"
                  />
                </div>
                <span>当前角色：{currentPersona.displayName || currentPersona.name}</span>
              </div>
            )}
            <button
              onClick={() => setIsCreateModalOpen(true)}
              className="flex items-center gap-1.5 px-4 py-2 bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-500 hover:to-fuchsia-500 active:scale-95 text-white text-sm font-semibold rounded-xl shadow-lg shadow-violet-600/30 transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>创建语音房</span>
            </button>
          </div>
        </div>
      </header>

      {/* 核心内容区 */}
      <main className="max-w-6xl mx-auto px-4 py-8 relative z-10">
        {loading ? (
          <div className="min-h-[50vh] flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-8 h-8 text-violet-500 animate-spin" />
            <p className="text-zinc-500 text-sm">正在检索声波轨道...</p>
          </div>
        ) : rooms.length === 0 ? (
          <div className="min-h-[50vh] flex flex-col items-center justify-center text-center p-8 border border-purple-500/30 rounded-3xl bg-slate-900/60 backdrop-blur-xl shadow-2xl shadow-purple-950/60 relative overflow-hidden">
            <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-purple-600/30 via-pink-500/20 to-indigo-600/30 flex items-center justify-center mb-5 border border-pink-400/30 shadow-lg shadow-purple-500/40 animate-pulse">
              <Mic className="w-10 h-10 text-pink-300 drop-shadow-[0_0_12px_rgba(236,72,153,0.8)]" />
            </div>
            <h3 className="text-xl font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-purple-200 via-pink-200 to-indigo-200">
              星空中一片静谧 · 尚无开启中的语音房
            </h3>
            <p className="text-sm text-purple-200/80 mt-2 max-w-md leading-relaxed font-medium">
              漫漫星海，等待你的声波共鸣。现在就开播或创建一个专属语音房间，与大家畅游星空吧！
            </p>
            <div className="flex items-center gap-4 mt-6">
              <button
                onClick={() => setIsCreateModalOpen(true)}
                className="px-6 py-3 bg-gradient-to-r from-purple-600 via-pink-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 active:scale-95 text-white font-bold text-sm rounded-2xl shadow-lg shadow-purple-500/40 border border-pink-400/30 transition-all cursor-pointer flex items-center gap-2"
              >
                <Mic className="w-4 h-4" />
                <span>立即开播</span>
              </button>
              <button
                onClick={() => setIsCreateModalOpen(true)}
                className="px-6 py-3 bg-slate-800/80 hover:bg-slate-700/80 active:scale-95 text-purple-200 font-bold text-sm rounded-2xl border border-purple-500/30 transition-all cursor-pointer flex items-center gap-2 shadow-lg shadow-purple-900/20"
              >
                <Plus className="w-4 h-4 text-pink-400" />
                <span>+ 创建语音房</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {rooms.map((room) => (
              <div 
                key={room._id}
                onClick={() => navigate(`/voice-room/${room._id}`)}
                className="group relative rounded-2xl bg-gradient-to-b from-white/[0.05] to-transparent hover:from-white/[0.08] border border-white/10 hover:border-violet-500/30 transition-all duration-300 p-5 flex flex-col justify-between cursor-pointer shadow-lg hover:shadow-violet-500/5 active:scale-[0.98]"
              >
                {/* 顶栏：分类 tag + 在线人数 */}
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-violet-500/10 text-violet-300 border border-violet-500/20 text-xs">
                    {getCategoryIcon(room.category)}
                    <span>{getCategoryLabel(room.category)}</span>
                  </div>
                  
                  <div className="flex items-center gap-1 text-xs text-zinc-400">
                    <Users className="w-3.5 h-3.5" />
                    <span>麦上 8 座</span>
                  </div>
                </div>

                {/* 房间名称 & 介绍 */}
                <div className="mb-6">
                  <h3 className="text-lg font-bold group-hover:text-violet-300 transition-colors line-clamp-1">
                    {room.name}
                  </h3>
                  <p className="text-zinc-400 text-sm mt-1.5 line-clamp-2 h-10">
                    {room.description || '房主很神秘，什么介绍都没写～'}
                  </p>
                </div>

                {/* 底部：房主信息 & 进入房间按钮 */}
                <div className="flex items-center justify-between border-t border-white/5 pt-4">
                  <div className="flex items-center gap-2">
                    <div className="w-9 h-9 flex items-center justify-center">
                      <AvatarFrame
                        avatarUrl={room.creatorAvatar || ''}
                        frameName={getFrameNameFromUrl(room.creatorAvatarFrame)}
                        size="sm"
                      />
                    </div>
                    <div className="text-left">
                      <p className="text-xs text-zinc-500">房主</p>
                      <p className="text-xs text-zinc-300 font-medium line-clamp-1 max-w-[120px]">
                        {room.creatorName}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-0.5 text-xs text-violet-400 font-medium group-hover:translate-x-1 transition-transform">
                    <span>进入房间</span>
                    <ChevronRight className="w-4 h-4" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* 创建房间 Modal 弹窗 */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-md rounded-2xl bg-zinc-900 border border-white/10 overflow-hidden shadow-2xl shadow-violet-950/20">
            {/* 弹窗头部 */}
            <div className="px-6 py-5 border-b border-white/5 flex items-center justify-between">
              <h2 className="text-lg font-bold bg-clip-text text-transparent bg-gradient-to-r from-violet-200 to-fuchsia-200">
                创建全新语音房
              </h2>
              <button 
                onClick={() => setIsCreateModalOpen(false)}
                className="text-zinc-500 hover:text-white transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* 弹窗表单 */}
            <form onSubmit={handleCreateRoom} className="p-6 space-y-5">
              {/* 房间名称 */}
              <div className="space-y-1.5">
                <label className="text-xs text-zinc-400 font-medium block">房间名称 <span className="text-red-400">*</span></label>
                <input 
                  type="text"
                  maxLength={40}
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="给语音房间起个响亮的名字吧..."
                  className="w-full px-4 py-2.5 bg-black/30 border border-white/10 focus:border-violet-500/50 focus:ring-1 focus:ring-violet-500/30 rounded-xl text-sm placeholder-zinc-500 outline-none transition-all"
                  required
                />
              </div>

              {/* 房间介绍 */}
              <div className="space-y-1.5">
                <label className="text-xs text-zinc-400 font-medium block">房间介绍 (选填)</label>
                <textarea 
                  value={roomDesc}
                  onChange={(e) => setRoomDesc(e.target.value)}
                  placeholder="欢迎进来一起听歌聊天、吹水哈拉～"
                  className="w-full px-4 py-2.5 bg-black/30 border border-white/10 focus:border-violet-500/50 focus:ring-1 focus:ring-violet-500/30 rounded-xl text-sm placeholder-zinc-500 outline-none transition-all h-20 resize-none"
                />
              </div>

              {/* 房间分类 */}
              <div className="space-y-1.5">
                <label className="text-xs text-zinc-400 font-medium block">房间分类</label>
                <div className="grid grid-cols-5 gap-2">
                  {(['chat', 'music', 'game', 'study', 'rp'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={`py-2 rounded-lg border flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                        category === cat 
                          ? 'border-violet-500 bg-violet-600/15 text-violet-300' 
                          : 'border-white/5 bg-black/20 hover:border-white/10 text-zinc-400'
                      }`}
                    >
                      {getCategoryIcon(cat)}
                      <span className="text-[10px]">{getCategoryLabel(cat)}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* 隐私设置 */}
              <div className="flex items-center justify-between bg-black/20 p-3 rounded-xl border border-white/5">
                <div className="flex items-center gap-2">
                  {isPublic ? <Globe className="w-4 h-4 text-violet-400" /> : <Lock className="w-4 h-4 text-fuchsia-400" />}
                  <div>
                    <h4 className="text-xs font-semibold text-zinc-300">
                      {isPublic ? '公开房间' : '私密房间'}
                    </h4>
                    <p className="text-[10px] text-zinc-500">
                      {isPublic ? '房间将对星空中的所有人可见' : '仅持有链接或邀请的用户可进'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPublic(!isPublic)}
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer ${isPublic ? 'bg-violet-600' : 'bg-zinc-700'}`}
                >
                  <div className={`bg-white w-5 h-5 rounded-full shadow-md transform transition-transform ${isPublic ? 'translate-x-5' : 'translate-x-0'}`} />
                </button>
              </div>

              {/* 确定创建按钮 */}
              <div className="flex items-center gap-3 pt-4 border-t border-white/5">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl border border-white/10 hover:bg-white/5 active:scale-95 transition-all text-sm font-medium text-zinc-400 hover:text-white cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-500 hover:to-fuchsia-500 disabled:opacity-50 active:scale-95 transition-all text-sm font-semibold flex items-center justify-center gap-1.5 shadow-lg shadow-violet-600/25 cursor-pointer"
                >
                  {creating && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{creating ? '开启中...' : '确认开播'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default VoiceRooms;
