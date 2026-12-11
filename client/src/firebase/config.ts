// client/src/firebase/config.ts
// 纯前端展示模式认证兼容桩（无 Firebase SDK 初始化或网络请求）

export const auth = {
  currentUser: null,
  onAuthStateChanged: (callback: (user: null) => void) => {
    if (typeof callback === 'function') {
      setTimeout(() => callback(null), 0);
    }
    return () => {};
  },
  signOut: async () => {},
} as any;