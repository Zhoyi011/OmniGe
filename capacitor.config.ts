import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.omnige.app',
  appName: '万物阁 OmniGe',
  webDir: 'dist',
  overrideUserAgent: 'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/116.0.0.0 Mobile Safari/537.36',
  server: {
    androidScheme: 'https',
    hostname: 'localhost',
    cleartext: true,
    allowNavigation: [
      '*'
    ]
  },
  android: {
    overrideUserAgent: 'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/116.0.0.0 Mobile Safari/537.36',
    allowMixedContent: true,
    buildOptions: {
      keystorePath: undefined,
      keystoreAlias: undefined,
    }
  },
  plugins: {
    GoogleAuth: {
      scopes: [
        "profile",
        "email"
      ],
      // 💡 提示：此处的 clientId 和 androidClientId 应当配置为您的 Firebase/Google Cloud 控制台中的“Web 客户端 ID”（Web Client ID）。
      // 这里的示例 ID 是基于您的项目 ID 67446719459 生成的默认示例。打包时，Android 原生登录会自动调用它生成 idToken。
      clientId: "67446719459-l6l4rqg0gogogchsoc33h5t0tnsupb2q.apps.googleusercontent.com",
      androidClientId: "67446719459-l6l4rqg0gogogchsoc33h5t0tnsupb2q.apps.googleusercontent.com",
      forceCodeForRefreshToken: true
    }
  }
};

export default config;
