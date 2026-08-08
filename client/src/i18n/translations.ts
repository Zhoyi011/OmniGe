// client/src/i18n/translations.ts

export type Language = 'zh-CN' | 'zh-TW' | 'en-US';
export const Language = {
  ZH_CN: 'zh-CN' as Language,
  ZH_TW: 'zh-TW' as Language,
  EN_US: 'en-US' as Language,
};

export const translations = {
  'zh-CN': {
    // 通用
    'common.confirm': '确认',
    'common.cancel': '取消',
    'common.save': '保存',
    'common.delete': '删除',
    'common.edit': '编辑',
    'common.loading': '加载中...',
    'common.success': '操作成功',
    'common.error': '发生错误',
    'common.back': '返回',
    'common.next': '下一步',
    'common.prev': '上一步',
    'common.settings': '设置',
    'common.language': '语言设置',
    'common.search': '搜索',
    'common.submit': '提交',
    'common.upload': '上传',
    'common.close': '关闭',

    // 认证
    'auth.login': '登录',
    'auth.register': '注册',
    'auth.username': '用户名',
    'auth.password': '密码',
    'auth.inviteCode': '邀请码',
    'auth.loginTitle': '欢迎回到万物阁',
    'auth.registerTitle': '开启万物阁之旅',
    'auth.noAccount': '还没有账号？',
    'auth.hasAccount': '已有账号？',
    'auth.selectLanguage': '选择语言 / Select Language',

    // 角色 mode & OC
    'persona.create': '创建角色',
    'persona.name': '角色名称',
    'persona.description': '角色人设 / 简介',
    'persona.avatar': '角色头像',
    'persona.roleMode': '角色模式',
    'persona.modeNormal': '普通角色',
    'persona.modeNormalDesc': '衍生角色/同人产物或经典网络设定',
    'persona.modeOC': '原创角色',
    'persona.modeOCDesc': '自主原创设计 OC，名字右侧带橙色【原创】标识',
    'persona.tagOC': '原创',
    'persona.coupleNest': '情侣小窝',
    'persona.proposeToOther': '向对方求婚',

    // 房间 / 群组
    'room.create': '创建群组',
    'room.name': '群组名称',
    'room.avatar': '群头像',
    'room.description': '群简介',
    'room.requireAvatar': '创建群组前必须上传并裁剪群头像',

    // 婚礼与 CP
    'wedding.title': '预约世纪婚礼',
    'wedding.step1': '基本信息',
    'wedding.step2': '挑选伴侣',
    'wedding.step3': '场地主题',
    'wedding.step4': '信物誓言',
    'wedding.noCPNotice': '您尚未用戒指绑定伴侣，请先去背包使用戒指求婚',
    'wedding.boundCP': '已绑定 CP',
    'wedding.selectVenue': '挑选婚礼场地主题',
    'wedding.selectRing': '挑选仪式信物戒指',
    'wedding.vows': '婚礼誓言',

    // 商城
    'shop.title': '万物尊享商城',
    'shop.currencyDiamonds': '钻石',
    'shop.preview': '效果预览',
    'shop.buy': '购买',
    'shop.owned': '已拥有',
    'shop.equip': '佩戴',
    'shop.equipped': '佩戴中',

    // 裁剪 Modal
    'crop.title': '自由裁剪图片',
    'crop.rotate': '旋转',
    'crop.reset': '还原',
    'crop.cancel': '取消',
    'crop.confirm': '确认裁剪',
    'crop.processing': '处理中...',

    // 服务条款与隐私政策 (Legal)
    'legal.title': '服务条款与隐私政策',
    'legal.subtitle': '万物阁用户合规协议、原创角色 (OC) 版权与隐私数据说明',
    'legal.lastUpdated': '最后更新于 2026年8月',
    'legal.agree': '我已阅读并同意',
    'legal.readMore': '查看条款详情',
    'legal.tab1Title': '1. 服务条款概览与账号安全',
    'legal.tab2Title': '2. OC 原创角色版权保护声明',
    'legal.tab3Title': '3. AI 生成内容免责与合规声明',
    'legal.tab4Title': '4. 虚拟货币与道具交易规则',
    'legal.tab5Title': '5. 隐私政策与数据加密存储说明',

    // 更新日志 (Changelog)
    'changelog.title': '万物阁更新日志',
    'changelog.subtitle': '实时同步版本迭代动态、功能演进与 Discord 节点记录',
    'changelog.empty': '暂无更新日志记录',
    'changelog.manualAdd': '手动添加日志',
    'changelog.syncGithub': '应急同步 GitHub',
    'changelog.commitSha': '版本 SHA',
    'changelog.author': '贡献者',
  },

  'zh-TW': {
    // 通用
    'common.confirm': '確認',
    'common.cancel': '取消',
    'common.save': '儲存',
    'common.delete': '刪除',
    'common.edit': '編輯',
    'common.loading': '載入中...',
    'common.success': '操作成功',
    'common.error': '發生錯誤',
    'common.back': '返回',
    'common.next': '下一步',
    'common.prev': '上一步',
    'common.settings': '設定',
    'common.language': '語言設定',
    'common.search': '搜尋',
    'common.submit': '提交',
    'common.upload': '上傳',
    'common.close': '關閉',

    // 認證
    'auth.login': '登入',
    'auth.register': '註冊',
    'auth.username': '使用者名稱',
    'auth.password': '密碼',
    'auth.inviteCode': '邀請碼',
    'auth.loginTitle': '歡迎回到萬物閣',
    'auth.registerTitle': '開啟萬物閣之旅',
    'auth.noAccount': '還沒有帳號？',
    'auth.hasAccount': '已有帳號？',
    'auth.selectLanguage': '選擇語言 / Select Language',

    // 角色 mode & OC
    'persona.create': '建立角色',
    'persona.name': '角色名稱',
    'persona.description': '角色人設 / 簡介',
    'persona.avatar': '角色頭像',
    'persona.roleMode': '角色模式',
    'persona.modeNormal': '普通角色',
    'persona.modeNormalDesc': '衍生角色/同人產物或經典網路設定',
    'persona.modeOC': '原創角色',
    'persona.modeOCDesc': '自主原創設計 OC，名字右側帶橙色【原創】標識',
    'persona.tagOC': '原創',
    'persona.coupleNest': '情侶小窩',
    'persona.proposeToOther': '向對方求婚',

    // 房間 / 群組
    'room.create': '建立群組',
    'room.name': '群組名稱',
    'room.avatar': '群頭像',
    'room.description': '群簡介',
    'room.requireAvatar': '建立群組前必須上傳並裁剪群頭像',

    // 婚禮與 CP
    'wedding.title': '預約世紀婚禮',
    'wedding.step1': '基本資訊',
    'wedding.step2': '挑選伴侶',
    'wedding.step3': '場地主題',
    'wedding.step4': '信物誓言',
    'wedding.noCPNotice': '您尚未用戒指綁定伴侶，請先去背包使用戒指求婚',
    'wedding.boundCP': '已綁定 CP',
    'wedding.selectVenue': '挑選婚禮場地主題',
    'wedding.selectRing': '挑選儀式信物戒指',
    'wedding.vows': '婚禮誓言',

    // 商城
    'shop.title': '萬物尊享商城',
    'shop.currencyDiamonds': '鑽石',
    'shop.preview': '效果預覽',
    'shop.buy': '購買',
    'shop.owned': '已擁有',
    'shop.equip': '佩戴',
    'shop.equipped': '佩戴中',

    // 裁剪 Modal
    'crop.title': '自由裁剪圖片',
    'crop.rotate': '旋轉',
    'crop.reset': '還原',
    'crop.cancel': '取消',
    'crop.confirm': '確認裁剪',
    'crop.processing': '處理中...',

    // 服務條款與隱私政策 (Legal)
    'legal.title': '服務條款與隱私政策',
    'legal.subtitle': '萬物閣使用者合規協議、原創角色 (OC) 版權與隱私資料說明',
    'legal.lastUpdated': '最後更新於 2026年8月',
    'legal.agree': '我已閱讀並同意',
    'legal.readMore': '檢視條款詳情',
    'legal.tab1Title': '1. 服務條款概覽與帳號安全',
    'legal.tab2Title': '2. OC 原創角色版權保護聲明',
    'legal.tab3Title': '3. AI 生成內容免責與合規聲明',
    'legal.tab4Title': '4. 虛擬貨幣與道具交易規則',
    'legal.tab5Title': '5. 隱私政策與資料加密儲存說明',

    // 更新日誌 (Changelog)
    'changelog.title': '萬物閣更新日誌',
    'changelog.subtitle': '實時同步版本迭代動態、功能演進與 Discord 節點記錄',
    'changelog.empty': '暫無更新日誌記錄',
    'changelog.manualAdd': '手動新增日誌',
    'changelog.syncGithub': '應急同步 GitHub',
    'changelog.commitSha': '版本 SHA',
    'changelog.author': '貢獻者',
  },

  'en-US': {
    // Common
    'common.confirm': 'Confirm',
    'common.cancel': 'Cancel',
    'common.save': 'Save',
    'common.delete': 'Delete',
    'common.edit': 'Edit',
    'common.loading': 'Loading...',
    'common.success': 'Operation successful',
    'common.error': 'An error occurred',
    'common.back': 'Back',
    'common.next': 'Next',
    'common.prev': 'Previous',
    'common.settings': 'Settings',
    'common.language': 'Language',
    'common.search': 'Search',
    'common.submit': 'Submit',
    'common.upload': 'Upload',
    'common.close': 'Close',

    // Auth
    'auth.login': 'Log In',
    'auth.register': 'Register',
    'auth.username': 'Username',
    'auth.password': 'Password',
    'auth.inviteCode': 'Invite Code',
    'auth.loginTitle': 'Welcome back to OmniGe',
    'auth.registerTitle': 'Join OmniGe Realm',
    'auth.noAccount': "Don't have an account?",
    'auth.hasAccount': 'Already have an account?',
    'auth.selectLanguage': 'Select Language',

    // Persona & OC
    'persona.create': 'Create Persona',
    'persona.name': 'Persona Name',
    'persona.description': 'Description & Persona Profile',
    'persona.avatar': 'Persona Avatar',
    'persona.roleMode': 'Role Mode',
    'persona.modeNormal': 'Normal Character',
    'persona.modeNormalDesc': 'Derived or classic fictional character',
    'persona.modeOC': 'Original Character',
    'persona.modeOCDesc': 'Your unique original character with orange OC badge',
    'persona.tagOC': 'OC',
    'persona.coupleNest': 'Couple Nest',
    'persona.proposeToOther': 'Propose Marriage',

    // Room / Group
    'room.create': 'Create Group',
    'room.name': 'Group Name',
    'room.avatar': 'Group Avatar',
    'room.description': 'Group Description',
    'room.requireAvatar': 'Group avatar is required before creation',

    // Wedding & CP
    'wedding.title': 'Schedule Grand Wedding',
    'wedding.step1': 'Basic Info',
    'wedding.step2': 'Choose Partner',
    'wedding.step3': 'Venue Theme',
    'wedding.step4': 'Ring & Vows',
    'wedding.noCPNotice': 'No ring-bound CP partner found. Use a wedding ring in inventory to propose first.',
    'wedding.boundCP': 'Bound CP',
    'wedding.selectVenue': 'Choose Wedding Venue Theme',
    'wedding.selectRing': 'Choose Ceremony Ring',
    'wedding.vows': 'Wedding Vows',

    // Shop
    'shop.title': 'OmniGe Premium Shop',
    'shop.currencyDiamonds': 'Diamonds',
    'shop.preview': 'Preview',
    'shop.buy': 'Purchase',
    'shop.owned': 'Owned',
    'shop.equip': 'Equip',
    'shop.equipped': 'Equipped',

    // Crop Modal
    'crop.title': 'Crop Image',
    'crop.rotate': 'Rotate',
    'crop.reset': 'Reset',
    'crop.cancel': 'Cancel',
    'crop.confirm': 'Crop & Save',
    'crop.processing': 'Processing...',

    // Legal Terms & Privacy
    'legal.title': 'Terms of Service & Privacy Policy',
    'legal.subtitle': 'User Agreement, OC Copyright Protection & Data Privacy Standards',
    'legal.lastUpdated': 'Last updated August 2026',
    'legal.agree': 'I have read and agree to',
    'legal.readMore': 'View Full Terms',
    'legal.tab1Title': '1. Terms Overview & Account Security',
    'legal.tab2Title': '2. OC Copyright Protection Statement',
    'legal.tab3Title': '3. AI Content Disclaimer & Compliance',
    'legal.tab4Title': '4. Virtual Currency & Item Trading Rules',
    'legal.tab5Title': '5. Privacy Policy & Data Encryption',

    // Changelog
    'changelog.title': 'OmniGe Realm Changelog',
    'changelog.subtitle': 'Real-time version updates, feature evolutions, and Discord commit timeline',
    'changelog.empty': 'No update logs found',
    'changelog.manualAdd': 'Add Log',
    'changelog.syncGithub': 'Sync GitHub',
    'changelog.commitSha': 'Commit SHA',
    'changelog.author': 'Contributor',
  }
};
