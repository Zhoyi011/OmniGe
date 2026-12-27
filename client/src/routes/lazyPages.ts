// client/src/routes/lazyPages.ts
import {
  createLazyWithRetry,
  createRoutePrefetcher,
  scheduleIdlePrefetch,
} from '../utils/routeLoading';

// ── 公开/认证页懒加载（LandingPage 保持同步导入以保证首屏 LCP） ──────────────
const loginModule = createLazyWithRetry(() => import('../components/auth/Login'));
const authPageModule = createLazyWithRetry(() =>
  import('../components/auth/AuthPage').then((m) => ({ default: m.AuthPage }))
);
const authCallbackModule = createLazyWithRetry(() => import('../components/auth/AuthCallback'));
const resetPasswordModule = createLazyWithRetry(() => import('../components/auth/ResetPasswordPage'));
const inviteCodeModule = createLazyWithRetry(() => import('../components/auth/InviteCode'));
const privacyModule = createLazyWithRetry(() => import('../components/legal/PrivacyPolicy'));
const termsModule = createLazyWithRetry(() => import('../components/legal/TermsOfService'));
const cropStudioModule = createLazyWithRetry(() => import('../pages/CropStudioPage'));

// ── 核心业务页面懒加载 ────────────────────────────────────────────────────────
const chatHomeModule = createLazyWithRetry(() => import('../components/chat/ChatHome'));
const personaManagerModule = createLazyWithRetry(() => import('../components/persona/PersonaManager'));
const personaDetailModule = createLazyWithRetry(() => import('../components/persona/PersonaDetail'));
const personaCreateModule = createLazyWithRetry(() => import('../components/persona/PersonaCreate'));
const settingsModule = createLazyWithRetry(() => import('../components/settings/Settings'));
const searchPageModule = createLazyWithRetry(() => import('../components/common/SearchPage'));
const changelogModule = createLazyWithRetry(() => import('../components/common/Changelog'));
const feedbackModule = createLazyWithRetry(() => import('../components/feedback/FeedbackPage'));
const mobileFeedModule = createLazyWithRetry(() => import('../components/feed/MobileFeed'));
const mobileHomeModule = createLazyWithRetry(() => import('../components/home/MobileHome'));
const shopModule = createLazyWithRetry(() => import('../components/shop/Shop'));
const inventoryModule = createLazyWithRetry(() => import('../components/inventory/Inventory'));
const onboardingModule = createLazyWithRetry(() => import('../components/onboarding/OnboardingWizard'));
const emojiManagerModule = createLazyWithRetry(() =>
  import('../components/emoji/EmojiManager').then((m) => ({ default: m.EmojiManager }))
);
const groupDetailModule = createLazyWithRetry(() => import('../components/chat/GroupDetail'));
const groupSettingsModule = createLazyWithRetry(() => import('../components/chat/GroupSettings'));
const roomMembersModule = createLazyWithRetry(() => import('../components/chat/RoomMembers'));
const pendingRequestsModule = createLazyWithRetry(() => import('../components/chat/PendingRequests'));
const joinRoomModule = createLazyWithRetry(() => import('../components/chat/JoinRoom'));
const adminDashboardModule = createLazyWithRetry(() => import('../pages/admin/AdminDashboard'));

const voiceRoomsModule = createLazyWithRetry(() =>
  import('../pages/voice/VoiceRooms').then((m) => ({ default: m.VoiceRooms }))
);
const voiceRoomDetailModule = createLazyWithRetry(() =>
  import('../pages/voice/VoiceRoomDetail').then((m) => ({ default: m.VoiceRoomDetail }))
);
const musicPavilionRoomsModule = createLazyWithRetry(() =>
  import('../pages/music/MusicPavilionRooms').then((m) => ({ default: m.MusicPavilionRooms }))
);
const musicPavilionDetailModule = createLazyWithRetry(() =>
  import('../pages/music/MusicPavilionDetail').then((m) => ({ default: m.MusicPavilionDetail }))
);

// ── 全局与布局内重型弹窗/浮层按需懒加载（避免污染主壳与首屏分包） ───────────────
export const LazyPWAStatusPrompt = createLazyWithRetry(() =>
  import('../components/common/PWAStatusPrompt').then((m) => ({ default: m.PWAStatusPrompt }))
).Component;
export const LazyAppUpdateManager = createLazyWithRetry(() =>
  import('../components/common/AppUpdateModal').then((m) => ({ default: m.AppUpdateManager }))
).Component;
export const LazyP2PIncomingFeedOverlay = createLazyWithRetry(() =>
  import('../components/chat/P2PHistorySyncModal').then((m) => ({ default: m.P2PIncomingFeedOverlay }))
).Component;

export const LazyMailboxModal = createLazyWithRetry(() =>
  import('../components/common/MailboxModal').then((m) => ({ default: m.MailboxModal }))
).Component;
export const LazyMiniChatDock = createLazyWithRetry(() =>
  import('../components/common/MiniChatDock').then((m) => ({ default: m.MiniChatDock }))
).Component;
export const LazyAddFriendModal = createLazyWithRetry(() => import('../components/friends/AddFriendModal')).Component;
export const LazyFriendList = createLazyWithRetry(() => import('../components/friends/FriendList')).Component;
export const LazyFriendRequests = createLazyWithRetry(() => import('../components/friends/FriendRequests')).Component;
export const LazyPrivateChat = createLazyWithRetry(() => import('../components/chat/PrivateChat')).Component;

// html5-qrcode / qrcode.react 仅在用户点击扫码或分享时才按需加载
export const qrScannerModule = createLazyWithRetry(() =>
  import('../components/qrcode/QRCodeScannerModal').then((m) => ({ default: m.QRCodeScannerModal }))
);
export const qrGeneratorModule = createLazyWithRetry(() =>
  import('../components/qrcode/QRCodeGeneratorModal').then((m) => ({ default: m.QRCodeGeneratorModal }))
);
export const LazyQRCodeScannerModal = qrScannerModule.Component;
export const LazyQRCodeGeneratorModal = qrGeneratorModule.Component;

// ── 页面组件导出 ──────────────────────────────────────────────────────────────
export const Login = loginModule.Component;
export const AuthPage = authPageModule.Component;
export const AuthCallback = authCallbackModule.Component;
export const ResetPasswordPage = resetPasswordModule.Component;
export const InviteCode = inviteCodeModule.Component;
export const PrivacyPolicy = privacyModule.Component;
export const TermsOfService = termsModule.Component;
export const CropStudioPage = cropStudioModule.Component;

export const ChatHome = chatHomeModule.Component;
export const PersonaManager = personaManagerModule.Component;
export const PersonaDetail = personaDetailModule.Component;
export const PersonaCreate = personaCreateModule.Component;
export const Settings = settingsModule.Component;
export const SearchPage = searchPageModule.Component;
export const Changelog = changelogModule.Component;
export const FeedbackPage = feedbackModule.Component;
export const MobileFeed = mobileFeedModule.Component;
export const MobileHome = mobileHomeModule.Component;
export const Shop = shopModule.Component;
export const Inventory = inventoryModule.Component;
export const OnboardingWizard = onboardingModule.Component;
export const EmojiManager = emojiManagerModule.Component;
export const GroupDetail = groupDetailModule.Component;
export const GroupSettings = groupSettingsModule.Component;
export const RoomMembers = roomMembersModule.Component;
export const PendingRequests = pendingRequestsModule.Component;
export const JoinRoom = joinRoomModule.Component;
export const AdminDashboard = adminDashboardModule.Component;

export const VoiceRooms = voiceRoomsModule.Component;
export const VoiceRoomDetail = voiceRoomDetailModule.Component;
export const MusicPavilionRooms = musicPavilionRoomsModule.Component;
export const MusicPavilionDetail = musicPavilionDetailModule.Component;

// ── 统一路由预加载表（复用同一份 Promise 缓存） ───────────────────────────────
const routePrefetcher = createRoutePrefetcher([
  { id: 'login', match: (p) => p === '/login', preload: loginModule.preload },
  { id: 'register', match: (p) => p === '/register', preload: authPageModule.preload },
  { id: 'reset-password', match: (p) => p === '/auth/reset-password', preload: resetPasswordModule.preload },
  { id: 'privacy', match: (p) => p === '/privacy', preload: privacyModule.preload },
  { id: 'terms', match: (p) => p === '/terms', preload: termsModule.preload },
  { id: 'crop', match: (p) => p === '/crop', preload: cropStudioModule.preload },
  {
    id: 'chat',
    match: (p) => p === '/chat' || p.startsWith('/chat/') || p.startsWith('/private-chat/'),
    preload: chatHomeModule.preload,
  },
  { id: 'feed', match: (p) => p === '/feed', preload: mobileFeedModule.preload },
  { id: 'home', match: (p) => p === '/home', preload: mobileHomeModule.preload },
  { id: 'persona-create', match: (p) => p === '/persona/create', preload: personaCreateModule.preload },
  { id: 'persona-detail', match: (p) => p.startsWith('/persona/'), preload: personaDetailModule.preload },
  { id: 'persona', match: (p) => p === '/persona', preload: personaManagerModule.preload },
  { id: 'settings', match: (p) => p === '/settings', preload: settingsModule.preload },
  { id: 'search', match: (p) => p === '/search', preload: searchPageModule.preload },
  { id: 'changelog', match: (p) => p === '/changelog', preload: changelogModule.preload },
  { id: 'feedback', match: (p) => p === '/feedback', preload: feedbackModule.preload },
  { id: 'shop', match: (p) => p === '/shop', preload: shopModule.preload },
  { id: 'inventory', match: (p) => p === '/inventory', preload: inventoryModule.preload },
  { id: 'emojis', match: (p) => p === '/emojis', preload: emojiManagerModule.preload },
  { id: 'voice-room-detail', match: (p) => p.startsWith('/voice-room/'), preload: voiceRoomDetailModule.preload },
  { id: 'voice-rooms', match: (p) => p === '/voice-rooms', preload: voiceRoomsModule.preload },
  {
    id: 'music-pavilion-detail',
    match: (p) => p.startsWith('/music-pavilion/'),
    preload: musicPavilionDetailModule.preload,
  },
  { id: 'music-pavilion', match: (p) => p === '/music-pavilion', preload: musicPavilionRoomsModule.preload },
  { id: 'admin', match: (p) => p === '/admin/dashboard', preload: adminDashboardModule.preload },
  { id: 'group-settings', match: (p) => /^\/group\/[^/]+\/settings$/.test(p), preload: groupSettingsModule.preload },
  { id: 'group-detail', match: (p) => p.startsWith('/group/'), preload: groupDetailModule.preload },
  { id: 'room-members', match: (p) => /^\/room\/[^/]+\/members$/.test(p), preload: roomMembersModule.preload },
  { id: 'room-pending', match: (p) => /^\/room\/[^/]+\/pending$/.test(p), preload: pendingRequestsModule.preload },
  { id: 'join-room', match: (p) => p.startsWith('/join/'), preload: joinRoomModule.preload },
]);

export function prefetchRoute(pathname: string): void {
  void routePrefetcher.prefetchRoute(pathname);
}

/**
 * 构建悬停/聚焦/触摸即预加载的事件属性，缩短点击后的等待时间
 */
export function getPrefetchHandlers(pathname: string) {
  const trigger = () => {
    void routePrefetcher.prefetchRoute(pathname);
  };
  return {
    onMouseEnter: trigger,
    onFocus: trigger,
    onTouchStart: trigger,
  };
}

/**
 * 在空闲时段预加载高频页面（自动跳过省流量或 2G 网络）
 */
export function scheduleIdleRoutePrefetch(isAuthenticated: boolean): () => void {
  const targets = isAuthenticated
    ? ['/chat', '/feed', '/home', '/persona']
    : ['/login', '/register'];

  return scheduleIdlePrefetch(() => {
    routePrefetcher.prefetchRoutes(targets);
  }, 1600);
}
