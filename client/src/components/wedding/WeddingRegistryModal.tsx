// client/src/components/wedding/WeddingRegistryModal.tsx
import React, { useState } from 'react';
import { Heart, Sparkles, X, Check, Award, ChevronRight, PenTool, Calendar, Wand2 } from 'lucide-react';
import { weddingApi } from '../../services/weddingApi';
import toast from 'react-hot-toast';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  currentUser?: any;
  onSuccess: () => void;
}

const RINGS = [
  { name: '草莓藤蔓戒指', price: 520, rarity: 'rare', image: 'https://images.unsplash.com/photo-1605100804763-247f67b3557e?w=200&q=80', desc: '清甜草莓与嫩绿藤蔓交织的浪漫信物' },
  { name: '星海永恒钻戒', price: 1314, rarity: 'epic', image: 'https://images.unsplash.com/photo-1598560917505-59a3ad559071?w=200&q=80', desc: '蕴藏浩瀚星辰之光的永恒钻戒' },
  { name: '世纪真爱之冠戒指', price: 5200, rarity: 'legendary', image: 'https://images.unsplash.com/photo-1603561591411-07134e71a2a9?w=200&q=80', desc: '至高无上的真爱皇冠，万物为证' }
];

const VENUES = [
  { name: '梦幻粉色圣殿', price: 0, image: 'https://images.unsplash.com/photo-1519741497674-611481863552?w=400&q=80', desc: '粉色浪漫玫瑰与神圣白金拱门 (默认)' },
  { name: '星空海滩教堂', price: 999, image: 'https://images.unsplash.com/photo-1544077960-604201fe74bc?w=400&q=80', desc: '海浪声声与浩瀚星空流星雨' },
  { name: '皇家玫瑰庄园', price: 1999, image: 'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?w=400&q=80', desc: '繁花似锦的皇家庄园与红毯金殿' }
];

const VOW_TEMPLATES = [
  { label: '🌟 二次元契约', text: '以万物之名结为连理，从今往后，不论世界如何变幻，你都是我唯一的救赎。' },
  { label: '📜 执子之手', text: '无论贫穷富贵，健康抑或疾病，我都将执子之手，与子偕老，永生相伴。' },
  { label: '✨ 星海之誓', text: '浩瀚星海中千万人路过，唯独你是我眼里的星光，愿此生与你共赴璀璨旅程。' },
  { label: '💖 永恒守护', text: '把未来的每一天都交给我吧，我会用全部的温存与偏爱守护你的笑容。' }
];

export const WeddingRegistryModal: React.FC<Props> = ({ isOpen, onClose, currentUser, onSuccess }) => {
  const [step, setStep] = useState(1);
  const userNick = currentUser?.displayName || currentUser?.username || '小狼尊';
  const [partnerName, setPartnerName] = useState('小羽');
  const [weddingTitle, setWeddingTitle] = useState(`【${userNick} & 小羽】的世纪婚礼`);
  const [selectedRing, setSelectedRing] = useState(RINGS[0].name);
  const [selectedVenue, setSelectedVenue] = useState(VENUES[0].name);
  const [customVows, setCustomVows] = useState('无论贫穷富贵，生老病死，我都将执子之手，与子偕老。');
  
  // 默认开启时间：当前时间后推1小时
  const defaultDateStr = new Date(Date.now() + 3600000).toISOString().slice(0, 16);
  const [scheduledTime, setScheduledTime] = useState(defaultDateStr);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleRecommendTitle = () => {
    const titles = [
      `【${userNick} & ${partnerName}】的浪漫世纪婚典`,
      `${userNick} ❤️ ${partnerName} 的小婚礼`,
      `万物为证 · ${userNick} 与 ${partnerName} 的永恒誓约`
    ];
    const randomTitle = titles[Math.floor(Math.random() * titles.length)];
    setWeddingTitle(randomTitle);
    toast.success('✨ 已自动填入推荐标题！');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const res = await weddingApi.createWedding({
        title: weddingTitle,
        weddingTitle,
        vows: customVows,
        customVows,
        venueTheme: selectedVenue,
        ringType: selectedRing,
        scheduledTime: scheduledTime ? new Date(scheduledTime).toISOString() : new Date().toISOString(),
        weddingDate: scheduledTime ? new Date(scheduledTime).toISOString() : new Date().toISOString(),
        groomId: currentUser?._id,
        brideId: currentUser?._id
      });

      if (res.success) {
        toast.success('🎉 婚礼成功预订预约！全服广播已通知！');
        onSuccess();
      } else {
        toast.error(res.message || '预约婚礼失败');
      }
    } catch (err) {
      toast.error('请求出错，请重试');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-fadeIn">
      <div className="w-full max-w-xl bg-slate-900 border border-pink-500/40 rounded-3xl p-6 shadow-2xl relative text-white overflow-hidden">
        {/* 背景光晕 */}
        <div className="absolute top-0 right-0 w-64 h-64 bg-pink-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="flex items-center justify-between pb-4 mb-4 border-b border-pink-500/20">
          <div className="flex items-center gap-2">
            <Heart className="w-5 h-5 text-pink-500 fill-pink-500 animate-pulse" />
            <h2 className="text-lg font-bold text-pink-200">预约世纪婚礼 (Step {step}/4)</h2>
          </div>
          <button onClick={onClose} className="p-1 rounded-full text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 步骤 1: 自定义婚礼标题、伴侣与预约时间 */}
        {step === 1 && (
          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-pink-300">个性化婚礼标题</label>
                <button
                  type="button"
                  onClick={handleRecommendTitle}
                  className="text-[11px] text-pink-400 hover:text-pink-300 flex items-center gap-1 font-semibold"
                >
                  <Wand2 className="w-3 h-3" /> 一键推荐标题
                </button>
              </div>
              <input
                type="text"
                value={weddingTitle}
                onChange={e => setWeddingTitle(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl bg-slate-800 border border-pink-500/30 text-white text-sm focus:outline-none focus:border-pink-500"
                placeholder="请输入婚礼标题（如：小狼尊 & 小羽 的小婚礼）"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-pink-300 mb-1">挚爱伴侣昵称</label>
              <input
                type="text"
                value={partnerName}
                onChange={e => setPartnerName(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl bg-slate-800 border border-pink-500/30 text-white text-sm focus:outline-none focus:border-pink-500"
                placeholder="请输入伴侣昵称或用户名"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-pink-300 mb-1 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" /> 预约婚礼开启时间
              </label>
              <input
                type="datetime-local"
                value={scheduledTime}
                onChange={e => setScheduledTime(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl bg-slate-800 border border-pink-500/30 text-white text-sm focus:outline-none focus:border-pink-500"
              />
            </div>
          </div>
        )}

        {/* 步骤 2: 挑选定情信物婚戒 */}
        {step === 2 && (
          <div className="space-y-3">
            <label className="block text-xs font-bold text-pink-300">挑选定情信物婚戒</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {RINGS.map(r => (
                <div
                  key={r.name}
                  onClick={() => setSelectedRing(r.name)}
                  className={`cursor-pointer p-3 rounded-2xl border text-center transition-all ${
                    selectedRing === r.name
                      ? 'bg-pink-950/80 border-pink-500 shadow-lg shadow-pink-500/30 scale-105'
                      : 'bg-slate-800/80 border-slate-700 hover:border-pink-500/40'
                  }`}
                >
                  <img src={r.image} alt="" className="w-14 h-14 object-cover rounded-full mx-auto mb-2 border border-pink-300" />
                  <div className="text-xs font-bold text-pink-200 truncate">{r.name}</div>
                  <div className="text-[11px] text-amber-300 font-bold mt-1">💎 {r.price} 钻石</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 步骤 3: 挑选婚礼场地主题 */}
        {step === 3 && (
          <div className="space-y-3">
            <label className="block text-xs font-bold text-pink-300">挑选婚礼场地主题</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {VENUES.map(v => (
                <div
                  key={v.name}
                  onClick={() => setSelectedVenue(v.name)}
                  className={`cursor-pointer p-3 rounded-2xl border text-center transition-all ${
                    selectedVenue === v.name
                      ? 'bg-pink-950/80 border-pink-500 shadow-lg shadow-pink-500/30 scale-105'
                      : 'bg-slate-800/80 border-slate-700 hover:border-pink-500/40'
                  }`}
                >
                  <img src={v.image} alt="" className="w-full h-16 object-cover rounded-xl mb-2 border border-pink-300" />
                  <div className="text-xs font-bold text-pink-200 truncate">{v.name}</div>
                  <div className="text-[11px] text-amber-300 font-bold mt-1">{v.price === 0 ? '免费默认' : `💎 ${v.price} 钻石`}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 步骤 4: 自定义与快捷誓言模版 */}
        {step === 4 && (
          <div className="space-y-3">
            <label className="block text-xs font-bold text-pink-300 flex items-center justify-between">
              <span className="flex items-center gap-1">
                <PenTool className="w-3.5 h-3.5" /> 自定义誓言编辑 (Custom Vows)
              </span>
              <span className="text-[10px] text-slate-400">选择推荐誓言或自由撰写</span>
            </label>

            {/* 浪漫 / 二次元誓言模版快选 */}
            <div className="grid grid-cols-2 gap-2 mb-2">
              {VOW_TEMPLATES.map((tpl, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setCustomVows(tpl.text)}
                  className="p-2 rounded-xl bg-slate-800 hover:bg-pink-950/60 border border-pink-500/20 hover:border-pink-500 text-left transition-all"
                >
                  <div className="text-xs font-bold text-pink-200">{tpl.label}</div>
                  <div className="text-[10px] text-slate-400 line-clamp-1 mt-0.5">{tpl.text}</div>
                </button>
              ))}
            </div>

            <textarea
              rows={4}
              value={customVows}
              onChange={e => setCustomVows(e.target.value)}
              className="w-full p-3 rounded-xl bg-slate-800 border border-pink-500/30 text-white text-xs sm:text-sm focus:outline-none focus:border-pink-500 leading-relaxed"
              placeholder="请输入自定义结婚誓言..."
            />
          </div>
        )}

        {/* 底部按钮 */}
        <div className="flex items-center justify-between pt-6 mt-6 border-t border-pink-500/20">
          {step > 1 ? (
            <button
              onClick={() => setStep(step - 1)}
              className="px-4 py-2 rounded-full bg-slate-800 text-slate-300 text-xs font-bold hover:bg-slate-700"
            >
              上一步
            </button>
          ) : <div />}

          {step < 4 ? (
            <button
              onClick={() => setStep(step + 1)}
              className="px-6 py-2 rounded-full bg-pink-500 text-white text-xs font-bold hover:bg-pink-600 flex items-center gap-1"
            >
              下一步 <ChevronRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              onClick={handleSubmit}
              disabled={isSubmitting}
              className="px-6 py-2.5 rounded-full bg-gradient-to-r from-pink-500 to-rose-500 text-white font-bold text-xs shadow-lg shadow-pink-500/40 hover:scale-105 active:scale-95 transition-all"
            >
              {isSubmitting ? '预订中...' : '提交预约婚礼大殿'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
