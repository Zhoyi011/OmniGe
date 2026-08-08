import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, ShieldCheck, FileText, Sparkles, Lock, Coins, Cpu, Globe, ChevronRight, UserCheck } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import { LanguageSelector } from '../common/LanguageSelector';

interface Props {
  isOpen?: boolean;
  onClose?: () => void;
  defaultTab?: string;
  isStandalone?: boolean; // 如果作为路由独立页面使用
}

export const TermsAndPrivacyModal: React.FC<Props> = ({
  isOpen = true,
  onClose,
  defaultTab = 'tab1',
  isStandalone = false
}) => {
  const { t, language } = useI18n();
  const [activeTab, setActiveTab] = useState<string>(defaultTab);

  if (!isOpen && !isStandalone) return null;

  // 对应 5 个核心章节的多语言文本字典
  const legalSections = [
    {
      id: 'tab1',
      icon: <ShieldCheck className="w-5 h-5 text-cyan-400" />,
      badge: '01',
      title: {
        'zh-CN': '1. 服务条款概览与账号安全',
        'zh-TW': '1. 服務條款概覽與帳號安全',
        'en-US': '1. Terms Overview & Account Security'
      },
      content: {
        'zh-CN': [
          '欢迎来到万物阁 (OmniGe)！本服务条款是您（用户）与万物阁平台之间关于使用万物阁服务所订立的契约。',
          '【账号注册与安全】：用户须使用真实且有效的身份注册账号，妥善保管账号密码及身份令牌。因个人保管不善导致的数据泄露或财产损失，由用户自行承担。',
          '【行为准则】：严禁在平台传播违法违规、侵害他人隐私、仇恨言论或未经授权的商业广告。违反规则的账号将面临限制发言、暂扣虚拟财产直至永久封禁处理。',
          '【设备与环境】：万物阁支持 Web、PWA 以及 Capacitor Native 多端无缝互通，请确保从平台官方渠道获取客户端程序，以防遭遇恶意木马注入。'
        ],
        'zh-TW': [
          '歡迎來到萬物閣 (OmniGe)！本服務條款是您（使用者）與萬物閣平台之間關於使用萬物閣服務所訂立的契約。',
          '【帳號註冊與安全】：使用者須使用真實且有效的身份註冊帳號，妥善保管帳號密碼及身份令牌。因個人保管不善導致的資料洩露或財產損失，由使用者自行承擔。',
          '【行為準則】：嚴禁在平台傳播違法違規、侵害他人隱私、仇恨言論或未經授權的商業廣告。違反規則的帳號將面臨限制發言、暫扣虛擬財產直至永久封禁處理。',
          '【設備與環境】：萬物閣支援 Web、PWA 以及 Capacitor Native 多端無縫互通，請確保從平台官方渠道獲取用戶端程序，以防遭遇惡意木馬注入。'
        ],
        'en-US': [
          'Welcome to OmniGe Realm! These Terms of Service constitute a binding contract between you (the user) and the OmniGe Platform.',
          '【Account Registration & Security】: Users must register with valid information and keep their credentials secure. Any loss caused by negligence in safeguarding credentials shall be the user responsibility.',
          '【User Code of Conduct】: Transmitting unlawful, hateful, privacy-violating, or unauthorized advertising content is strictly prohibited. Violators face mute penalties, item restrictions, or permanent bans.',
          '【Platform Interoperability】: OmniGe supports Web, PWA, and Capacitor Native apps. Please ensure client software is downloaded from official domains to prevent security threats.'
        ]
      }
    },
    {
      id: 'tab2',
      icon: <Sparkles className="w-5 h-5 text-amber-400" />,
      badge: '02',
      title: {
        'zh-CN': '2. OC (Original Character) 原创角色版权保护',
        'zh-TW': '2. OC (Original Character) 原創角色版權保護',
        'en-US': '2. OC (Original Character) Copyright Protection'
      },
      content: {
        'zh-CN': [
          '万物阁高度尊重并坚决维护原创角色 (OC, Original Character) 创作者的核心知识产权。',
          '【OC 橙色专属标识】：在万物阁创建并设定为“原创角色”的 Persona，名字右侧将附带官方橙色【原创】专属勋章。',
          '【版权归属】：用户在平台创作的 OC 人设文本、设定文案、自定义世界观及关联形象，其著作权与完整知识产权均归原作者完全所有。',
          '【侵权申诉与保护机制】：严禁盗用、未经授权洗稿抄袭他人 OC 设定。如发现侵权行为，作者可通过“检举/举报”提交原案证据，平台将在 24 小时内核实并下架侵权内容。'
        ],
        'zh-TW': [
          '萬物閣高度尊重並堅決維護原創角色 (OC, Original Character) 創作者的核心知識產權。',
          '【OC 橙色專屬標識】：在萬物閣建立並設定為「原創角色」的 Persona，名字右側將附帶官方橙色【原創】專屬勳章。',
          '【版權歸屬】：使用者在平台創作的 OC 人設文本、設定文案、自訂世界觀及關聯形象，其著作權與完整知識產權均歸原作者完全所有。',
          '【侵權申訴與保護機制】：嚴禁盜用、未經授權洗稿抄襲他人 OC 設定。如發現侵權行為，作者可透過「檢舉/舉報」提交原案證據，平台將在 24 小時內核實並下架侵權內容。'
        ],
        'en-US': [
          'OmniGe strongly respects and enforces the core intellectual property rights of Original Character (OC) creators.',
          '【OC Orange Badge】: Personas created as "Original Character" display an exclusive official orange [OC] badge beside their name.',
          '【Copyright Ownership】: All user-authored OC lore, profiles, customized worldviews, and associated art remain 100% owned by the original creator.',
          '【Infringement Protection & Takedown】: Unauthorized copying or plagiarism of OC settings is strictly forbidden. Creators can file takedown requests via the Report system for immediate removal.'
        ]
      }
    },
    {
      id: 'tab3',
      icon: <Cpu className="w-5 h-5 text-purple-400" />,
      badge: '03',
      title: {
        'zh-CN': '3. AI 生成内容免责与合规声明',
        'zh-TW': '3. AI 生成內容免責與合規聲明',
        'en-US': '3. AI-Generated Content Disclaimer & Compliance'
      },
      content: {
        'zh-CN': [
          '万物阁嵌入了先进的前沿大语言模型 (如 Gemini API 及内置 AI Agent 交互引擎)，用于辅助生成剧情、辅助对话与文案演绎。',
          '【AI 输出免责】：AI 导出的对话文本、故事演练及角色表达均为大模型基于特定提示词的拟真演绎，不代表万物阁平台的官方观点或立场。',
          '【合规与安全防护】：平台已配置严格的敏感词过滤与安全风控网关，禁止利用 AI 生成违反法律法规、暴力血腥或极端的违法不良信息。',
          '【AI 模型训练隐私隔离】：万物阁承诺，用户的私密对话数据不会被公开用于通用大模型的未经授权训练。'
        ],
        'zh-TW': [
          '萬物閣嵌入了先進的前沿大語言模型 (如 Gemini API 及內置 AI Agent 互動引擎)，用於輔助生成劇情、輔助對話與文案演譯。',
          '【AI 輸出免責】：AI 導出的對話文本、故事演練及角色表達均為大模型基於特定提示詞的擬真演譯，不代表萬物閣平台的官方觀點或立場。',
          '【合規與安全防護】：平台已配置嚴格的敏感詞過濾與安全風控網關，禁止利用 AI 生成違反法律法規、暴力血腥或極端的違法不良資訊。',
          '【AI 模型訓練隱私隔離】：萬物閣承諾，使用者的私密對話資料不會被公開用於通用大模型的未經授權訓練。'
        ],
        'en-US': [
          'OmniGe integrates state-of-the-art Large Language Models (including Gemini API and AI Agent engines) for roleplay dialogs and creative storytelling.',
          '【AI Output Disclaimer】: AI-generated responses and story loops are machine simulations and do not reflect the official views or endorsements of OmniGe.',
          '【Content Safety Shield】: Automated filters actively inspect AI requests to prevent unlawful, violent, or policy-violating content creation.',
          '【Model Training Privacy Isolation】: Private user chat logs are NEVER used for public un-consented AI model training.'
        ]
      }
    },
    {
      id: 'tab4',
      icon: <Coins className="w-5 h-5 text-emerald-400" />,
      badge: '04',
      title: {
        'zh-CN': '4. 虚拟货币（钻石/道具）使用规则',
        'zh-TW': '4. 虛擬貨幣（鑽石/道具）使用規則',
        'en-US': '4. Virtual Currency & Items Trading Rules'
      },
      content: {
        'zh-CN': [
          '【万物阁虚拟货币】：平台内部包含钻石 (Diamonds)、糖果 (Candy) 及各类角色挂件/婚礼信物道具。虚拟货币仅供在万物阁平台内体验增值服务。',
          '【禁私下线下交易】：严禁利用平台虚拟道具或钻石进行现实货币的私下返现、赌博或非法资金洗钱套现。一经发现，平台有权冻结相关账号财产。',
          '【道具消费与不可逆】：虚拟道具与婚礼特权一经购买或兑换绑定，除非因平台系统级重叠故障，原则上不支持退款或逆向兑现。'
        ],
        'zh-TW': [
          '【萬物閣虛擬貨幣】：平台內部包含鑽石 (Diamonds)、糖果 (Candy) 及各類角色掛件/婚禮信物道具。虛擬貨幣僅供在萬物閣平台內體驗增值服務。',
          '【禁私下線下交易】：嚴禁利用平台虛擬道具或鑽石進行現實貨幣的私下返現、賭博或非法資金洗錢套現。一經發現，平台有權凍結相關帳號財產。',
          '【道具消費與不可逆】：虛擬道具與婚禮特權一經購買或兌換綁定，除非因平台系統級重疊故障，原則上不支援退款或逆向兌現。'
        ],
        'en-US': [
          '【Virtual Assets】: OmniGe virtual assets include Diamonds, Candy drops, and custom avatar frames/rings. They are designed solely for in-app features.',
          '【Prohibition of RMT & Cashout】: Off-platform real-money trading, gambling, or illicit financial transactions using virtual assets are strictly prohibited.',
          '【Transaction Finality】: Purchased or redeemed virtual items are non-refundable once applied, except in cases of technical platform duplicate errors.'
        ]
      }
    },
    {
      id: 'tab5',
      icon: <Lock className="w-5 h-5 text-rose-400" />,
      badge: '05',
      title: {
        'zh-CN': '5. 隐私政策与数据加密存储说明',
        'zh-TW': '5. 隱私政策與資料加密儲存說明',
        'en-US': '5. Privacy Policy & Data Encryption Storage'
      },
      content: {
        'zh-CN': [
          '万物阁高度重视用户的个人隐私与数据安全，严格遵守通用数据保护准则。',
          '【传输与存储加密】：平台全站采用 HTTPS / WSS SSL 通信加密传输。关键敏感字段（如密码哈希、二步验证 Token）在 MongoDB 中采用强单向 Salt 散列存储。',
          '【数据访问与查阅权限】：平台不会向任何第三方出卖或泄露用户的个人聊天记录、好友关系链或角色档案。',
          '【账号注销与数据抹除】：用户拥有对自己账号数据的完全控制权，可通过系统设置提出账号注销，平台将永久抹除关联的所有个人身份信息。'
        ],
        'zh-TW': [
          '萬物閣高度重視使用者的個人隱私與資料安全，嚴格遵守通用資料保護準則。',
          '【傳輸與儲存加密】：平台全站採用 HTTPS / WSS SSL 通訊加密傳輸。關鍵敏感欄位（如密碼雜湊、二步驗證 Token）在 MongoDB 中採用強單向 Salt 散列儲存。',
          '【資料存取與查閱權限】：平台不會向任何第三方出售或洩露使用者的個人對話記錄、好友關係鏈或角色檔案。',
          '【帳號註銷與資料抹除】：使用者擁有對自己帳號資料的完全控制權，可透過系統設定提出帳號註銷，平台將永久抹除關聯的所有個人身份資訊。'
        ],
        'en-US': [
          'OmniGe places paramount importance on safeguarding user privacy and personal data security.',
          '【Encryption Standards】: All communications utilize SSL/TLS HTTPS & Secure WebSockets. Sensitive fields such as passwords are salted and hashed in MongoDB.',
          '【No Third-Party Data Selling】: Personal chat logs, friendship networks, and persona archives are NEVER sold or shared with third-party advertisers.',
          '【Account Erasure Rights】: Users retain full ownership over their data and can request complete account deletion from the Settings panel.'
        ]
      }
    }
  ];

  const currentTab = legalSections.find(s => s.id === activeTab) || legalSections[0];

  const modalContent = (
    <div className="relative w-full max-w-4xl max-h-[88vh] md:max-h-[85vh] flex flex-col rounded-3xl bg-slate-900/90 text-slate-100 border border-slate-800/80 backdrop-blur-xl shadow-2xl overflow-hidden">
      
      {/* 顶栏 Header */}
      <div className="px-6 py-4 bg-slate-900/90 border-b border-slate-800/80 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-400">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              {t('legal.title', '服务条款与隐私政策')}
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30 font-mono">
                v2026.8
              </span>
            </h2>
            <p className="text-xs text-slate-400">
              {t('legal.subtitle', '万物阁用户合规协议、原创角色 (OC) 版权与隐私数据说明')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <LanguageSelector variant="inline" className="scale-90" />
          {onClose && (
            <button
              onClick={onClose}
              className="p-2 rounded-full hover:bg-white/10 text-slate-400 hover:text-white transition"
              title={t('common.close', '关闭')}
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* 主体内容区 (三端适配 Split Panel) */}
      <div className="flex-1 flex flex-col md:flex-row overflow-hidden min-h-0">
        
        {/* 左侧/顶部 章节目录 Tabs */}
        <div className="w-full md:w-80 bg-slate-950/60 border-b md:border-b-0 md:border-r border-slate-800/80 p-3 overflow-y-auto shrink-0 space-y-1.5">
          {legalSections.map(section => {
            const isSelected = activeTab === section.id;
            const tabTitle = section.title[language] || section.title['zh-CN'];
            return (
              <button
                key={section.id}
                onClick={() => setActiveTab(section.id)}
                className={`w-full flex items-center justify-between p-3 rounded-2xl text-left text-xs font-medium transition-all duration-200 group ${
                  isSelected
                    ? 'bg-gradient-to-r from-purple-600/30 to-pink-600/20 text-white border border-purple-500/40 shadow-lg shadow-purple-950/40'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className={`p-1.5 rounded-lg shrink-0 ${isSelected ? 'bg-purple-500/20' : 'bg-slate-800/60 group-hover:bg-slate-800'}`}>
                    {section.icon}
                  </span>
                  <span className="truncate">{tabTitle}</span>
                </div>
                <ChevronRight className={`w-4 h-4 shrink-0 transition-transform ${isSelected ? 'rotate-90 text-purple-400' : 'opacity-40'}`} />
              </button>
            );
          })}
        </div>

        {/* 右侧/下侧 条款正文展板 */}
        <div className="flex-1 p-6 overflow-y-auto space-y-6 bg-slate-900/40">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-800/80">
            <div className="p-3 rounded-2xl bg-slate-800/80 border border-slate-700/60">
              {currentTab.icon}
            </div>
            <div>
              <span className="text-xs font-mono text-purple-400">SECTION {currentTab.badge}</span>
              <h3 className="text-lg font-bold text-white">
                {currentTab.title[language] || currentTab.title['zh-CN']}
              </h3>
            </div>
          </div>

          <div className="space-y-4 text-xs md:text-sm text-slate-300 leading-relaxed">
            {(currentTab.content[language] || currentTab.content['zh-CN']).map((paragraph, idx) => (
              <div
                key={idx}
                className="p-4 rounded-2xl bg-slate-800/40 border border-slate-800/80 hover:border-slate-700/80 transition"
              >
                <p className="whitespace-pre-wrap">{paragraph}</p>
              </div>
            ))}
          </div>

          {/* 版权与合规尾巴 */}
          <div className="mt-8 pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-between text-xs text-slate-500 gap-2">
            <span className="flex items-center gap-1">
              <UserCheck className="w-4 h-4 text-purple-400" />
              {t('legal.lastUpdated', '最后更新于 2026年8月')}
            </span>
            <span>OmniGe Realm © 2026 All Rights Reserved</span>
          </div>
        </div>

      </div>

      {/* 底部确认按钮栏 */}
      {onClose && (
        <div className="p-4 bg-slate-950/80 border-t border-slate-800/80 flex items-center justify-between shrink-0">
          <div className="text-xs text-slate-400 flex items-center gap-1.5">
            <Globe className="w-4 h-4 text-cyan-400" />
            <span>{t('legal.agree', '我已阅读并了解相关条款')}</span>
          </div>
          <button
            onClick={onClose}
            className="px-6 py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 to-pink-600 text-white font-medium text-xs hover:from-purple-500 hover:to-pink-500 shadow-lg shadow-purple-950/50 transition active:scale-95"
          >
            {t('common.confirm', '确认已阅')}
          </button>
        </div>
      )}

    </div>
  );

  if (isStandalone) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 md:p-8">
        {modalContent}
      </div>
    );
  }

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-6 bg-black/80 backdrop-blur-md">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          className="w-full flex justify-center"
        >
          {modalContent}
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default TermsAndPrivacyModal;
