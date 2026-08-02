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
  if (env && env.VITE_API_BASE_URL) {
    return env.VITE_API_BASE_URL.replace(/\/api$/, '');
  }
  if (env && env.VITE_SERVER_URL) {
    return env.VITE_SERVER_URL.replace(/\/api$/, '');
  }
  return 'https://rp-chatv1-0.onrender.com';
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
      console.warn('[Behavior Tracker] Failed to report duration:', error);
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
