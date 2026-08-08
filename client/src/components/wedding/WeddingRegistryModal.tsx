// client/src/components/wedding/WeddingRegistryModal.tsx
import React, { useState, useEffect } from 'react';
import { Heart, Sparkles, X, ChevronRight, ChevronLeft, PenTool, Calendar, Wand2, Clock, AlertCircle, Check, MapPin, User } from 'lucide-react';
import { weddingApi } from '../../services/weddingApi';
import toast from 'react-hot-toast';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  currentUser?: any;
  onSuccess: () => void;
}

const VENUE_THEMES = [
  {
    id: '梦幻粉色圣殿',
    name: '梦幻粉色圣殿',
    desc: '粉色浪漫玫瑰与神圣白金拱门（默认圣殿）',
    priceText: '免费预订',
    image: 'https://images.unsplash.com/photo-1519741497674-611481863552?w=400&q=80',
    badge: '推荐'
  },
  {
    id: '星空海滩教堂',
    name: '星空海滩教堂',
    desc: '海浪声声与浩瀚星空流星雨交相辉映',
    priceText: '150 钻石',
    image: 'https://images.unsplash.com/photo-1544077960-604201fe74bc?w=400&q=80',
    badge: '浪漫'
  },
  {
    id: '皇家玫瑰庄园',
    name: '皇家玫瑰庄园',
    desc: '繁花似锦的皇家庄园与红毯金殿',
    priceText: '200 钻石',
    image: 'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?w=400&q=80',
    badge: '尊贵'
  }
];

const RINGS = [
  { name: '草莓藤蔓戒指', price: 100, rarity: 'rare', image: 'https://images.unsplash.com/photo-1605100804763-247f67b3557e?w=200&q=80', desc: '清甜草莓与嫩绿藤蔓交织的浪漫信物' },
  { name: '星海永恒钻戒', price: 50, rarity: 'epic', image: 'https://images.unsplash.com/photo-1598560917505-59a3ad559071?w=200&q=80', desc: '蕴藏浩瀚星辰之光的永恒钻戒' },
  { name: '世纪真爱之冠戒指', price: 100, rarity: 'legendary', image: 'https://images.unsplash.com/photo-1603561591411-07134e71a2a9?w=200&q=80', desc: '至高无上的真爱皇冠，万物为证' }
];

const VOW_TEMPLATES = [
  { label: '🌟 二次元契约', text: '以万物之名结为连理，从今往后，不论世界如何变幻，你都是我唯一的救赎。' },
  { label: '📜 执子之手', text: '无论贫穷富贵，健康抑或疾病，我都将执子之手，与子偕老，永生相伴。' },
  { label: '✨ 星海之誓', text: '浩瀚星海中千万人路过，唯独你是我眼里的星光，愿此生与你共赴璀璨旅程。' },
  { label: '💖 永恒守护', text: '把未来的每一天都交给我吧，我会用全部的温存与偏爱守护你的笑容。' }
];

// 拟物光影 GlassDatePicker 组件 (纯精美 Popover 挑时间，不显示丑陋原生 input)
const GlassDatePicker: React.FC<{
  value: Date;
  onChange: (d: Date) => void;
}> = ({ value, onChange }) => {
  const [showPicker, setShowPicker] = useState(false);

  // 日期快捷选项
  const presets = [
    { label: '今晚 20:00', get: () => { const d = new Date(); d.setHours(20, 0, 0, 0); if (d < new Date()) d.setDate(d.getDate() + 1); return d; } },
    { label: '今晚 21:14', get: () => { const d = new Date(); d.setHours(21, 14, 0, 0); if (d < new Date()) d.setDate(d.getDate() + 1); return d; } },
    { label: '明晚 20:00', get: () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(20, 0, 0, 0); return d; } },
    { label: '后天 13:14', get: () => { const d = new Date(); d.setDate(d.getDate() + 2); d.setHours(13, 14, 0, 0); return d; } }
  ];

  const formattedStr = `${value.getFullYear()}年${value.getMonth() + 1}月${value.getDate()}日 ${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`;

  const addHours = (h: number) => {
    const d = new Date(value.getTime() + h * 3600000);
    onChange(d);
  };

  const addDays = (days: number) => {
    const d = new Date(value);
    d.setDate(d.getDate() + days);
    onChange(d);
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setShowPicker(!showPicker)}
        className="w-full px-4 py-3 rounded-2xl bg-slate-800/90 border border-pink-500/40 text-pink-100 font-bold text-sm flex items-center justify-between hover:bg-slate-750 transition-all shadow-inner shadow-black/40 group active:scale-[0.99]"
      >
        <div className="flex items-center gap-2.5">
          <Calendar className="w-4.5 h-4.5 text-pink-400 group-hover:scale-110 transition-transform" />
          <span>{formattedStr}</span>
        </div>
        <div className="text-[11px] bg-gradient-to-r from-pink-500/20 to-purple-500/20 text-pink-300 border border-pink-500/40 px-2.5 py-0.5 rounded-full font-mono font-bold shadow-sm">
          吉日良辰
        </div>
      </button>

      {/* 拟物光影 Glass Popover */}
      {showPicker && (
        <div className="absolute left-0 right-0 top-full mt-2 z-50 p-4 bg-slate-900/95 border border-pink-500/50 rounded-2xl backdrop-blur-xl shadow-2xl shadow-pink-950/80 space-y-3 animate-fadeIn">
          <div className="text-xs font-bold text-pink-300 flex items-center justify-between">
            <span className="flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-pink-400" /> 选择举行仪式时间
            </span>
            <button onClick={() => setShowPicker(false)} className="text-slate-400 hover:text-white text-xs px-1">✕</button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {presets.map((p, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  onChange(p.get());
                  setShowPicker(false);
                  toast.success(`📅 已选择婚礼时刻：${p.label}`);
                }}
                className="px-3 py-2 rounded-xl bg-slate-800/80 hover:bg-pink-900/50 border border-pink-500/20 hover:border-pink-400 text-left text-xs text-pink-100 transition-all font-semibold flex items-center justify-between"
              >
                <span>{p.label}</span>
                <Sparkles className="w-3 h-3 text-pink-400" />
              </button>
            ))}
          </div>

          {/* 微调按钮组 */}
          <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-xs">
            <span className="text-slate-400 text-[11px]">快捷调整:</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => addHours(1)}
                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-pink-500/30 text-pink-200 border border-pink-500/30 text-[11px]"
              >
                +1小时
              </button>
              <button
                type="button"
                onClick={() => addDays(1)}
                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-pink-500/30 text-pink-200 border border-pink-500/30 text-[11px]"
              >
                +1天
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const WeddingRegistryModal: React.FC<Props> = ({ isOpen, onClose, currentUser, onSuccess }) => {
  const [step, setStep] = useState(1);
  
  const [coupleData, setCoupleData] = useState<any>(null);
  const [loadingCP, setLoadingCP] = useState(true);

  // Step 1: 标题 & 时间 (无硬编码名称)
  const [weddingTitle, setWeddingTitle] = useState('');
  const [scheduledDate, setScheduledDate] = useState<Date>(new Date(Date.now() + 3600000));

  // Step 2: 挑选结婚伴侣 (根据戒指绑定的 CP)
  const [selectedPartnerId, setSelectedPartnerId] = useState<string>('');
  const [partnerObj, setPartnerObj] = useState<any>(null);

  // Step 3: 挑选场地主题
  const [selectedVenue, setSelectedVenue] = useState<string>('梦幻粉色圣殿');

  // Step 4: 戒指 & 誓言
  const [selectedRing, setSelectedRing] = useState(RINGS[0].name);
  const [customVows, setCustomVows] = useState('无论贫穷富贵，生老病死，我都将执子之手，与子偕老。');

  const [isSubmitting, setIsSubmitting] = useState(false);

  // 加载用户的 CP 小窝/关系数据
  useEffect(() => {
    if (isOpen) {
      setLoadingCP(true);
      weddingApi.getMyWedding()
        .then(res => {
          if (res.success && res.wedding) {
            setCoupleData(res.wedding);
            const partner = res.wedding.groomId?._id === currentUser?._id 
              ? res.wedding.brideId 
              : res.wedding.groomId;
            setPartnerObj(partner);
            if (partner?._id) {
              setSelectedPartnerId(partner._id);
            }
          } else {
            setCoupleData(null);
            setPartnerObj(null);
          }
        })
        .catch(() => {
          setCoupleData(null);
          setPartnerObj(null);
        })
        .finally(() => setLoadingCP(false));
    }
  }, [isOpen, currentUser]);

  if (!isOpen) return null;

  const handleRecommendTitle = () => {
    const pName = partnerObj?.displayName || partnerObj?.username || partnerObj?.name || '挚爱伴侣';
    const myName = currentUser?.displayName || currentUser?.username || '用户';
    const titles = [
      `【${myName} ❤️ ${pName}】的梦幻圣殿婚典`,
      `万物为证 · ${myName} 与 ${pName} 的永恒誓约`,
      `【${myName} & ${pName}】的世纪甜蜜时刻`
    ];
    const randomTitle = titles[Math.floor(Math.random() * titles.length)];
    setWeddingTitle(randomTitle);
    toast.success('✨ 已生成推荐典雅婚礼标题！');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!coupleData || !partnerObj) {
      toast.error('⚠️ 您尚未用戒指绑定伴侣，请先去背包使用戒指求婚！');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await weddingApi.createWedding({
        title: weddingTitle || `【万物为证】圣殿世纪婚典`,
        weddingTitle: weddingTitle || `【万物为证】圣殿世纪婚典`,
        vows: customVows,
        customVows,
        venueTheme: selectedVenue,
        ringType: selectedRing,
        scheduledTime: scheduledDate.toISOString(),
        weddingDate: scheduledDate.toISOString(),
        groomId: coupleData.groomId?._id || coupleData.groomId,
        brideId: coupleData.brideId?._id || coupleData.brideId
      });

      if (res.success) {
        toast.success('🎉 婚礼预约成功！广播日志已同步至万物阁！');
        onSuccess();
        onClose();
      } else {
        toast.error(res.message || '预约婚礼失败');
      }
    } catch (err: any) {
      toast.error(err?.message || '请求出错，请重试');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-fadeIn">
      <div className="w-full max-w-xl bg-slate-900 border border-pink-500/40 rounded-3xl p-6 shadow-2xl relative text-white overflow-hidden">
        {/* 背景光晕 */}
        <div className="absolute top-0 right-0 w-64 h-64 bg-pink-500/10 rounded-full blur-3xl pointer-events-none" />

        {/* Modal Header */}
        <div className="flex items-center justify-between pb-3 mb-4 border-b border-pink-500/20">
          <div className="flex items-center gap-2">
            <Heart className="w-5 h-5 text-pink-500 fill-pink-500 animate-pulse" />
            <h2 className="text-base font-bold text-pink-200">预约世纪婚礼 (Step {step}/4)</h2>
          </div>
          <button onClick={onClose} className="p-1 rounded-full text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Step Progress Bar */}
        <div className="flex items-center gap-1.5 mb-5">
          {[1, 2, 3, 4].map(s => (
            <div
              key={s}
              className={`h-1.5 flex-1 rounded-full transition-all ${
                s <= step ? 'bg-gradient-to-r from-pink-500 to-rose-500' : 'bg-slate-800'
              }`}
            />
          ))}
        </div>

        {/* Step 1/4: 基本信息与精美 GlassDatePicker */}
        {step === 1 && (
          <div className="space-y-4 animate-fadeIn">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-bold text-pink-300">婚礼主题名称</label>
                <button
                  type="button"
                  onClick={handleRecommendTitle}
                  className="text-[11px] text-pink-400 hover:text-pink-300 flex items-center gap-1 font-semibold"
                >
                  <Wand2 className="w-3 h-3" /> 灵感生成
                </button>
              </div>
              <input
                type="text"
                value={weddingTitle}
                onChange={e => setWeddingTitle(e.target.value)}
                className="w-full px-4 py-3 rounded-2xl bg-slate-800/90 border border-pink-500/30 text-white text-sm focus:outline-none focus:border-pink-500 placeholder-slate-500"
                placeholder="请输入自定义婚礼标题 (例：【浪漫星海】永恒誓约典礼)"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-pink-300 mb-1.5 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" /> 选定举行时刻 (GlassDatePicker)
              </label>
              <GlassDatePicker value={scheduledDate} onChange={setScheduledDate} />
            </div>
          </div>
        )}

        {/* Step 2/4: 挑选结婚伴侣 (从戒指绑定的 CP 检索) */}
        {step === 2 && (
          <div className="space-y-4 animate-fadeIn">
            <label className="block text-xs font-bold text-pink-300">挑选举行婚礼的伴侣</label>
            
            {loadingCP ? (
              <div className="py-8 text-center text-slate-400 text-xs">正在检索已绑定的 CP 伴侣...</div>
            ) : !coupleData || !partnerObj ? (
              <div className="py-8 px-4 text-center bg-pink-950/40 border border-pink-500/30 rounded-2xl space-y-3">
                <AlertCircle className="w-10 h-10 text-pink-400 mx-auto animate-bounce" />
                <h3 className="text-sm font-bold text-pink-200">未检测到已用戒指绑定的伴侣</h3>
                <p className="text-xs text-pink-300/80 max-w-md mx-auto leading-relaxed">
                  “您尚未用戒指绑定伴侣，请先去背包使用戒指求婚”。
                </p>
                <button
                  onClick={onClose}
                  className="px-5 py-2 rounded-full bg-gradient-to-r from-pink-500 to-purple-600 text-white font-bold text-xs shadow-lg shadow-pink-500/30 hover:opacity-90 transition active:scale-95"
                >
                  确定并去背包求婚
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div
                  onClick={() => setSelectedPartnerId(partnerObj._id)}
                  className={`p-4 rounded-2xl border transition-all flex items-center justify-between cursor-pointer ${
                    selectedPartnerId === partnerObj._id
                      ? 'bg-pink-950/80 border-pink-500 shadow-lg shadow-pink-500/30'
                      : 'bg-slate-800/80 border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <img
                      src={partnerObj.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&q=80'}
                      alt=""
                      className="w-12 h-12 rounded-full object-cover border border-pink-400/50"
                    />
                    <div>
                      <div className="text-sm font-bold text-pink-100 flex items-center gap-2">
                        <span>{partnerObj.displayName || partnerObj.username || partnerObj.name}</span>
                        <span className="text-[10px] bg-pink-500/20 text-pink-300 px-2 py-0.5 rounded-full font-bold border border-pink-500/30">
                          已绑定 CP
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">已通过婚戒确立羁绊关系</div>
                    </div>
                  </div>
                  <div className={`w-6 h-6 rounded-full border flex items-center justify-center ${
                    selectedPartnerId === partnerObj._id ? 'bg-pink-500 border-pink-400 text-white' : 'border-slate-600'
                  }`}>
                    {selectedPartnerId === partnerObj._id && <Check className="w-3.5 h-3.5" />}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Step 3/4: 挑选场地主题 */}
        {step === 3 && (
          <div className="space-y-3 animate-fadeIn">
            <label className="block text-xs font-bold text-pink-300 flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5" /> 挑选婚礼场地主题
            </label>
            <div className="grid grid-cols-1 gap-2.5">
              {VENUE_THEMES.map((vt) => (
                <div
                  key={vt.id}
                  onClick={() => setSelectedVenue(vt.id)}
                  className={`cursor-pointer p-3 rounded-2xl border transition-all flex items-center gap-3.5 ${
                    selectedVenue === vt.id
                      ? 'bg-pink-950/80 border-pink-500 shadow-lg shadow-pink-500/30'
                      : 'bg-slate-800/80 border-slate-700 hover:border-pink-500/40'
                  }`}
                >
                  <img src={vt.image} alt={vt.name} className="w-16 h-14 object-cover rounded-xl border border-pink-400/30" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-pink-100 truncate">{vt.name}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-pink-500/20 text-pink-300 font-mono border border-pink-500/30">
                        {vt.priceText}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5 truncate">{vt.desc}</p>
                  </div>
                  <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                    selectedVenue === vt.id ? 'bg-pink-500 border-pink-400 text-white' : 'border-slate-600'
                  }`}>
                    {selectedVenue === vt.id && <Check className="w-3 h-3" />}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Step 4/4: 戒指信物与誓言宣言 */}
        {step === 4 && (
          <div className="space-y-3 animate-fadeIn">
            <div>
              <label className="block text-xs font-bold text-pink-300 mb-1.5">挑选仪式信物戒指</label>
              <div className="grid grid-cols-3 gap-2">
                {RINGS.map(r => (
                  <div
                    key={r.name}
                    onClick={() => setSelectedRing(r.name)}
                    className={`cursor-pointer p-2.5 rounded-xl border text-center transition-all ${
                      selectedRing === r.name
                        ? 'bg-pink-950/80 border-pink-500 shadow-md shadow-pink-500/30'
                        : 'bg-slate-800/80 border-slate-700 hover:border-pink-500/40'
                    }`}
                  >
                    <img src={r.image} alt="" className="w-10 h-10 object-cover rounded-full mx-auto mb-1 border border-pink-300" />
                    <div className="text-[11px] font-bold text-pink-200 truncate">{r.name}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-2">
              <label className="block text-xs font-bold text-pink-300 mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <PenTool className="w-3.5 h-3.5" /> 撰写婚礼誓言
                </span>
              </label>

              <div className="grid grid-cols-2 gap-1.5 mb-2">
                {VOW_TEMPLATES.map((tpl, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setCustomVows(tpl.text)}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-pink-950/60 border border-pink-500/20 text-left transition-all"
                  >
                    <div className="text-[11px] font-bold text-pink-200">{tpl.label}</div>
                  </button>
                ))}
              </div>

              <textarea
                rows={3}
                value={customVows}
                onChange={e => setCustomVows(e.target.value)}
                className="w-full p-2.5 rounded-xl bg-slate-800 border border-pink-500/30 text-white text-xs focus:outline-none focus:border-pink-500 leading-relaxed resize-none"
                placeholder="请输入婚礼誓言..."
              />
            </div>
          </div>
        )}

        {/* 底部导航 */}
        <div className="flex items-center justify-between pt-4 mt-4 border-t border-pink-500/20">
          {step > 1 ? (
            <button
              onClick={() => setStep(step - 1)}
              className="px-4 py-2 rounded-full bg-slate-800 text-slate-300 text-xs font-bold hover:bg-slate-700 flex items-center gap-1"
            >
              <ChevronLeft className="w-4 h-4" /> 上一步
            </button>
          ) : <div />}

          {step < 4 ? (
            <button
              onClick={() => {
                if (step === 2 && (!coupleData || !partnerObj)) {
                  toast.error('您尚未绑定 CP 伴侣，请先去背包求婚');
                  return;
                }
                setStep(step + 1);
              }}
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
              {isSubmitting ? '提交预约中...' : '🎉 确认预约世纪婚礼'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
