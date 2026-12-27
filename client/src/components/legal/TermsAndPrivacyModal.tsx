import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, ShieldCheck, FileText, Sparkles, Lock, Coins, Cpu, Globe, ChevronRight, UserCheck } from 'lucide-react';
import { useI18n } from '../../i18n/i18nContextShared';
import { LanguageSelector } from '../common/LanguageSelector';
import SmartBackButton from '../common/SmartBackButton';

interface Props {
  isOpen?: boolean;
  onClose?: () => void;
  defaultTab?: string;
  isStandalone?: boolean;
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

  // 对应 5 个核心章节的多语言文本字典（增加账号数据加密、精细化冻结与虚拟资产归属说明）
  const legalSections = [
    {
      id: 'tab1',
      icon: <ShieldCheck className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />,
      badge: '01',
      title: {
        'zh-CN': '1. 服务条款概览与账号安全',
        'zh-TW': '1. 服務條款概覽與帳號安全',
        'en-US': '1. Terms Overview & Account Security'
      },
      content: {
        'zh-CN': [
          '欢迎来到万物阁 (OmniGe)！本服务条款是您（用户）与万物阁平台之间关于使用万物阁服务所订立的法定契约。',
          '【账号注册与安全】：用户须使用真实且有效的电子邮箱注册账号。全站密码依托 Supabase（PostgreSQL + Auth）采用强单向加盐散列存储，任何第三方无权获取明文。请妥善保管账号密码及登录凭证。',
          '【社区规则与限制】：严禁传播违规违法言论、人身攻击、仇恨言论或未经授权的广告。违规账号将根据具体情节承受【精细化冻结】（包含禁言、冻结发帖、冻结评论）或【全站封禁】。',
          '【设备与多端互通】：万物阁支持 Web、PWA 以及 Capacitor Native Android 多端无缝互通，请确保从平台官方渠道获取客户端应用，防止遭遇恶意注入。'
        ],
        'zh-TW': [
          '歡迎來到萬物閣 (OmniGe)！本服務條款是您（使用者）與萬物閣平台之間關於使用萬物閣服務所訂立的法定契約。',
          '【帳號註冊與安全】：使用者須使用真實且有效的電子郵箱註冊帳號。全站密碼依託 Supabase（PostgreSQL + Auth）採用強單向加鹽散列儲存，任何第三方無權獲取明文。請妥善保管帳號密碼及登入憑證。',
          '【社區規則與限制】：嚴禁傳播違規違法言論、人身攻擊、仇恨言論或未經授權的廣告。違規帳號將根據具體情節承受【精細化凍結】（包含禁言、凍結發帖、凍結評論）或【全站封禁】。',
          '【設備與多端互通】：萬物閣支援 Web、PWA 以及 Capacitor Native Android 多端無縫互通，請確保從平台官方渠道獲取用戶端應用，防止遭遇惡意注入。'
        ],
        'en-US': [
          'Welcome to OmniGe! These Terms of Service constitute a legally binding agreement between you (the user) and the OmniGe Platform.',
          '【Account Registration & Security】: Users must register with valid email credentials. Passwords are salted and hashed securely via Supabase (PostgreSQL + Auth). Users must keep their credentials safe.',
          '【Community Rules & Enforcement】: Unlawful, hateful, or abusive content is strictly prohibited. Violators will face refined permission freezing (chat, post, or comment blocks) or full bans.',
          '【Multi-Device Compatibility】: OmniGe supports Web, PWA, and Capacitor Native Android platforms. Please download software exclusively from official domains.'
        ]
      }
    },
    {
      id: 'tab2',
      icon: <Sparkles className="w-5 h-5 text-amber-600 dark:text-amber-400" />,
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
      icon: <Cpu className="w-5 h-5 text-purple-600 dark:text-purple-400" />,
      badge: '03',
      title: {
        'zh-CN': '3. AI 生成内容免责与合规声明',
        'zh-TW': '3. AI 生成內容免責與合規聲明',
        'en-US': '3. AI-Generated Content Disclaimer & Compliance'
      },
      content: {
        'zh-CN': [
          '万物阁嵌入了前沿大语言模型 (如 Gemini API 及内置 AI Agent 交互引擎)，用于辅助生成剧情、对话与文案演绎。',
          '【AI 输出免责】：AI 导出的对话文本、故事演练及角色表达均为大模型基于特定提示词的拟真演绎，不代表万物阁平台的官方观点或立场。',
          '【合规与安全防护】：平台已配置严格的敏感词过滤与安全风控网关，禁止利用 AI 生成违反法律法规、暴力血腥或极端的违法不良信息。',
          '【AI 模型训练隐私隔离】：万物阁承诺，用户的私密对话数据不会被公开用于通用大模型的未经授权训练。'
        ],
        'zh-TW': [
          '萬物閣嵌入了前沿大語言模型 (如 Gemini API 及內置 AI Agent 互動引擎)，用於輔助生成劇情、對話與文案演譯。',
          '【AI 輸出免責】：AI 導出的對話文本、故事演練及角色表達均為大模型基於特定提示詞的擬真演譯，不代表萬物閣平台的官方觀點或立場。',
          '【合規與安全防護】：平台已配置嚴格的敏感詞過濾與安全風控網關，禁止利用 AI 生成違反法律法規、暴力血腥或極端的違法不良資訊。',
          '【AI 模型訓練隱私隔離】：萬物閣承諾，使用者的私密對話資料不會被公開用於通用大模型的未經授權訓練。'
        ],
        'en-US': [
          'OmniGe integrates Large Language Models (including Gemini API and AI Agent engines) for roleplay dialogs and creative storytelling.',
          '【AI Output Disclaimer】: AI-generated responses and story loops are machine simulations and do not reflect official views of OmniGe.',
          '【Content Safety Shield】: Automated filters actively inspect AI requests to prevent unlawful, violent, or policy-violating content creation.',
          '【Model Training Privacy Isolation】: Private user chat logs are NEVER used for public un-consented AI model training.'
        ]
      }
    },
    {
      id: 'tab4',
      icon: <Coins className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />,
      badge: '04',
      title: {
        'zh-CN': '4. 虚拟资产（喜糖/道具/挂件）与最终解释权',
        'zh-TW': '4. 虛擬資產（喜糖/道具/掛件）與最終解釋權',
        'en-US': '4. Virtual Assets & Final Interpretation Rights'
      },
      content: {
        'zh-CN': [
          '【虚拟资产范畴】：平台内部包含喜糖/糖果 (Candy)、钻石 (Diamonds)、婚礼信物以及角色挂件/立绘特权。上述资产均属万物阁增值体验工具。',
          '【交易限制】：严禁利用平台虚拟道具或钻石进行现实货币的私下返现、线下买卖、赌博或非法资金套现。一经查实，平台有权冻结资产并对相关账号采取封禁。',
          '【最终解释权与不可逆】：虚拟道具与结婚特权一经兑换或绑定使用，原则上不可逆向退款或兑现。平台拥有虚拟资产配置与功能的最终官方解释权。'
        ],
        'zh-TW': [
          '【虛擬資產範疇】：平台內部包含喜糖/糖果 (Candy)、鑽石 (Diamonds)、婚禮信物以及角色掛件/立繪特權。上述資產均屬萬物閣增值體驗工具。',
          '【交易限制】：嚴禁利用平台虛擬道具或鑽石進行現實貨幣的私下返現、線下買賣、賭博或非法資金套現。一經查實，平台有權凍結資產並對相關帳號採取封禁。',
          '【最終解釋權與不可逆】：虛擬道具與結婚特權一經兌換或綁定使用，原則上不可逆向退款或兌現。平台擁有虛擬資產配置與功能的最終官方解釋權。'
        ],
        'en-US': [
          '【Virtual Assets Category】: Assets include Candy drops, Diamonds, wedding artifacts, and avatar frames. They are purely for in-app enhancement.',
          '【No Off-Platform RMT】: Real-money trading, gambling, or cashout operations using virtual assets are strictly prohibited.',
          '【Final Interpretation & Irreversibility】: Redeemed virtual items are final and non-refundable. OmniGe retains final interpretation rights over asset configurations.'
        ]
      }
    },
    {
      id: 'tab5',
      icon: <Lock className="w-5 h-5 text-rose-600 dark:text-rose-400" />,
      badge: '05',
      title: {
        'zh-CN': '5. 隐私政策与数据加密存储说明',
        'zh-TW': '5. 隱私政策與資料加密儲存說明',
        'en-US': '5. Privacy Policy & Data Encryption Standards'
      },
      content: {
        'zh-CN': [
          '万物阁高度重视用户的个人隐私与数据安全，严格遵守通用数据保护准则。',
          '【传输与存储加密】：平台全站采用 HTTPS / WSS SSL 加密通信。密码采用 Salt 散列存储。平台实施严格数据隔离机制，绝不泄漏或出卖用户数据。',
          '【数据访问与隐私保护】：平台绝不会向第三方出卖或非法共享用户的私密聊天记录、关系链及个人信息。',
          '【账号注销与数据抹除】：用户随时可在系统设置界面提交账号注销，系统将在核实后抹除关联的个人身份信息。'
        ],
        'zh-TW': [
          '萬物閣高度重視使用者的個人隱私與資料安全，嚴格遵守通用資料保護準則。',
          '【傳輸與儲存加密】：平台全站採用 HTTPS / WSS SSL 加密通訊。密碼採用 Salt 散列儲存。平台實施嚴格資料隔離機制，絕不洩漏或出售使用者資料。',
          '【資料存取與隱私保護】：平台絕不會向第三方出售或非法共享使用者的私密對話記錄、關係鏈及個人資訊。',
          '【帳號註銷與資料抹除】：使用者隨時可在系統設定界面提交帳號註銷，系統將在核實後抹除關聯的個人身份資訊。'
        ],
        'en-US': [
          'OmniGe prioritizes privacy and personal data protection under security standards.',
          '【Encryption Standards】: SSL/TLS HTTPS and WSS protocols encrypt all data in transit. Passwords are salted and hashed via Supabase (PostgreSQL + Auth) with strict row-level security isolation.',
          '【No Third-Party Selling】: Personal chat logs, friend networks, and persona profiles are NEVER sold or unlawfully shared.',
          '【Right to Erasure】: Users retain complete control to request account deletion and data erasure from the Settings page.'
        ]
      }
    }
  ];

  const currentTab = legalSections.find(s => s.id === activeTab) || legalSections[0];

  const modalContent = (
    <div className="relative w-full max-w-4xl max-h-[88dvh] md:max-h-[85dvh] flex flex-col rounded-3xl bg-white/90 dark:bg-slate-900/95 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-800 backdrop-blur-xl shadow-2xl overflow-hidden">
      
      {/* 顶栏 Header */}
      <div className="px-4 sm:px-5 py-3.5 sm:py-4 bg-slate-50/90 dark:bg-slate-900/90 border-b border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 shrink-0">
        <div className="flex items-center justify-between gap-2 w-full sm:w-auto sm:justify-start shrink-0">
          <div className="flex items-center gap-2 shrink-0">
            {isStandalone && !onClose && (
              <SmartBackButton
                variant="ghost"
                title={t('common.back', '返回')}
                ariaLabel={t('common.back', '返回')}
              />
            )}
            <div className="p-2 rounded-xl bg-purple-100 dark:bg-purple-500/10 border border-purple-200 dark:border-purple-500/20 text-purple-600 dark:text-purple-400 shrink-0">
              <ShieldCheck className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 sm:hidden">
            <LanguageSelector variant="inline" className="scale-90 origin-right" />
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-full bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white transition cursor-pointer shrink-0"
                title={t('common.close', '关闭')}
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-x-2 gap-y-1 leading-snug">
            <span className="min-w-0">{t('legal.title', '服务条款与隐私政策')}</span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-500/30 font-mono shrink-0">
              v2026.8
            </span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed mt-0.5">
            {t('legal.subtitle', '万物阁合规协议、数据加密保护、行为规范与虚拟资产条款')}
          </p>
        </div>

        <div className="hidden sm:flex items-center gap-2 shrink-0">
          <LanguageSelector variant="inline" className="scale-90 origin-right" />
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white transition cursor-pointer shrink-0"
              title={t('common.close', '关闭')}
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* 主体内容区 (适应 Mobile / Tablet / Desktop) */}
      <div className="flex-1 flex flex-col md:flex-row overflow-hidden min-h-0">
        
        {/* 左侧/顶部 章节目录 Tabs */}
        <div className="w-full md:w-80 bg-slate-100/60 dark:bg-slate-950/60 border-b md:border-b-0 md:border-r border-slate-200/80 dark:border-slate-800 p-3 overflow-y-auto shrink-0 space-y-1.5 custom-scrollbar">
          {legalSections.map(section => {
            const isSelected = activeTab === section.id;
            const tabTitle = section.title[language] || section.title['zh-CN'];
            return (
              <button
                key={section.id}
                onClick={() => setActiveTab(section.id)}
                className={`w-full flex items-center justify-between p-3 rounded-2xl text-left text-xs font-medium transition-all duration-200 cursor-pointer ${
                  isSelected
                    ? 'bg-purple-600 text-white shadow-md shadow-purple-500/20'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-200/50 dark:hover:bg-white/5'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className={`p-1.5 rounded-lg shrink-0 ${isSelected ? 'bg-white/20' : 'bg-slate-200/60 dark:bg-slate-800'}`}>
                    {section.icon}
                  </span>
                  <span className="truncate">{tabTitle}</span>
                </div>
                <ChevronRight className={`w-4 h-4 shrink-0 transition-transform ${isSelected ? 'rotate-90 text-white' : 'opacity-40'}`} />
              </button>
            );
          })}
        </div>

        {/* 右侧/下侧 条款正文展板 */}
        <div className="flex-1 p-5 md:p-6 overflow-y-auto space-y-5 bg-white/50 dark:bg-slate-900/40 custom-scrollbar">
          <div className="flex items-center gap-3 pb-3 border-b border-slate-200/80 dark:border-slate-800">
            <div className="p-2.5 rounded-2xl bg-purple-50 dark:bg-slate-800 border border-purple-100 dark:border-slate-700">
              {currentTab.icon}
            </div>
            <div>
              <span className="text-xs font-mono text-purple-600 dark:text-purple-400 font-bold">SECTION {currentTab.badge}</span>
              <h3 className="text-base md:text-lg font-bold text-slate-800 dark:text-white">
                {currentTab.title[language] || currentTab.title['zh-CN']}
              </h3>
            </div>
          </div>

          <div className="space-y-3.5 text-xs md:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            {(currentTab.content[language] || currentTab.content['zh-CN']).map((paragraph, idx) => (
              <div
                key={idx}
                className="p-4 rounded-2xl bg-white dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800/80 shadow-sm hover:border-purple-300 dark:hover:border-slate-700 transition"
              >
                <p className="whitespace-pre-wrap">{paragraph}</p>
              </div>
            ))}
          </div>

          {/* 版权与合规尾巴 */}
          <div className="mt-6 pt-4 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between text-xs text-slate-500 dark:text-slate-400 gap-2">
            <span className="flex items-center gap-1 font-medium">
              <UserCheck className="w-4 h-4 text-purple-600 dark:text-purple-400" />
              {t('legal.lastUpdated', '最后更新于 2026年8月')}
            </span>
            <span>OmniGe Studio © 2026 All Rights Reserved</span>
          </div>
        </div>

      </div>

      {/* 底部确认按钮栏 */}
      {onClose && (
        <div className="p-4 bg-slate-50/90 dark:bg-slate-950/80 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <Globe className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
            <span>{t('legal.agree', '我已阅读并了解相关条款')}</span>
          </div>
          <button
            onClick={onClose}
            className="px-6 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-medium text-xs shadow-md transition active:scale-95 cursor-pointer"
          >
            {t('common.confirm', '确认已阅')}
          </button>
        </div>
      )}

    </div>
  );

  if (isStandalone) {
    return (
      <div className="min-h-[100dvh] bg-slate-100 dark:bg-slate-950 flex items-center justify-center p-3 md:p-6">
        {modalContent}
      </div>
    );
  }

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[10000] flex items-center justify-center p-3 md:p-6 bg-slate-900/60 backdrop-blur-md">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 15 }}
          className="w-full flex justify-center"
        >
          {modalContent}
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default TermsAndPrivacyModal;
