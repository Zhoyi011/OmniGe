import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

const getImportMetaEnv = () => {
  try {
    return import.meta.env || {};
  } catch (e) {
    return {};
  }
};

const getBaseUrl = () => {
  const env = getImportMetaEnv();
  // 1. 如果你在打包或构建时设置了环境变量 VITE_SERVER_URL，则会优先使用该变量
  // 例如：在打包命令行中运行 VITE_SERVER_URL=https://your-app.onrender.com npm run build
  if (env && env.VITE_SERVER_URL) {
    return env.VITE_SERVER_URL;
  }
  
  // 2. 检查当前是否运行在 Capacitor (Android/iOS APP) 容器或本地静态文件协议下
  const isCapacitor = (
    ((window.hasOwnProperty('Capacitor') || (window as any).Capacitor !== undefined) && 
     (window as any).Capacitor?.getPlatform && (window as any).Capacitor.getPlatform() !== 'web') || 
    window.location.protocol === 'file:'
  );
  
  if (isCapacitor) {
    // 💡 提示：在这里填入你的 Render 后端网址（例如：https://rp-chat-backend.onrender.com）
    // 默认回退到当前的 AI Studio 开发服务器，这样无需配置即可在 App 中进行沙盒测试
    return 'https://rp-chatv1-0.onrender.com';
  }
  
  // 3. Web 网页版环境下，默认使用相对路径（即使用本地的反向代理）
  return '';
};
const SERVER_URL = getBaseUrl();
const API_BASE = SERVER_URL ? `${SERVER_URL}/api` : '/api';

export const useUserBehaviorTracker = () => {
  const location = useLocation();
  const currentPathRef = useRef(location.pathname);
  const startTimeRef = useRef(Date.now());
  const intervalRef = useRef<any>(null);

  const reportDuration = async (path: string, durationSec: number) => {
    const token = localStorage.getItem('token');
    if (!token || durationSec <= 0) return;

    try {
      await fetch(`${API_BASE}/user-behavior/track`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          page: path,
          duration: durationSec
        })
      });
    } catch (error) {
      console.error('[Behavior Tracker] Failed to report duration:', error);
    }
  };

  useEffect(() => {
    // When location path changes, report duration for the previous path
    const prevPath = currentPathRef.current;
    const elapsedSec = Math.round((Date.now() - startTimeRef.current) / 1000);

    if (elapsedSec > 0) {
      reportDuration(prevPath, elapsedSec);
    }

    // Update current path and reset start time
    currentPathRef.current = location.pathname;
    startTimeRef.current = Date.now();
  }, [location.pathname]);

  useEffect(() => {
    // Periodic reporting to capture active page stays (every 15 seconds)
    intervalRef.current = setInterval(() => {
      const elapsedSec = Math.round((Date.now() - startTimeRef.current) / 1000);
      if (elapsedSec >= 15) {
        reportDuration(currentPathRef.current, elapsedSec);
        startTimeRef.current = Date.now(); // reset start time for next interval
      }
    }, 15000);

    // Visibility change handling
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        const elapsedSec = Math.round((Date.now() - startTimeRef.current) / 1000);
        if (elapsedSec > 0) {
          reportDuration(currentPathRef.current, elapsedSec);
        }
      } else {
        startTimeRef.current = Date.now();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      
      // Final report on unmount
      const elapsedSec = Math.round((Date.now() - startTimeRef.current) / 1000);
      if (elapsedSec > 0) {
        reportDuration(currentPathRef.current, elapsedSec);
      }
    };
  }, []);
};
