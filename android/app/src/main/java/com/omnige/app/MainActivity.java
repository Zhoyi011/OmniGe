package com.omnige.app;

import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        
        // 🔒 确保 WebView 强制使用无 WebView 标识的干净 User-Agent
        // 彻底解决 Google OAuth 403 Disallowed_useragent 登录限制问题
        WebView webView = this.getBridge().getWebView();
        if (webView != null) {
            WebSettings settings = webView.getSettings();
            String defaultUA = settings.getUserAgentString();
            if (defaultUA != null) {
                // 移除 Android WebView 特有的 "; wv" 和 "Version/4.0" 等关键字，伪装成标准移动端 Chrome
                String cleanUA = defaultUA
                    .replaceAll("(?i);\\s*wv", "")
                    .replaceAll("(?i)Version/\\d+\\.\\d+", "");
                settings.setUserAgentString(cleanUA);
            }
        }
    }
}
