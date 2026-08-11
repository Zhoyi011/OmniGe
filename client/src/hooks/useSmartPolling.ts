import { useEffect, useRef, useCallback } from 'react';
import { showSeaSaltToast } from '../utils/seaSaltToast';
import { userApi } from '../services/userApi';

interface SmartPollingConfig {
  enabled?: boolean;
  activeInterval?: number;  // 默认 3 秒 (3000ms)
  hiddenInterval?: number;  // 默认 15 秒 (15000ms)
  notifications?: any[];
  setNotifications?: React.Dispatch<React.SetStateAction<any[]>>;
  setUnreadNotificationCount?: React.Dispatch<React.SetStateAction<number>>;
  diamonds?: number;
  setDiamonds?: React.Dispatch<React.SetStateAction<number>>;
  setPaidDiamonds?: React.Dispatch<React.SetStateAction<number>>;
  setFreeDiamonds?: React.Dispatch<React.SetStateAction<number>>;
  setUnreadTotal?: React.Dispatch<React.SetStateAction<number>>;
}

export function useSmartPolling(config: SmartPollingConfig = {}) {
  const {
    enabled = true,
    activeInterval = 3000,
    hiddenInterval = 15000,
    notifications,
    setNotifications,
    setUnreadNotificationCount,
    diamonds,
    setDiamonds,
    setPaidDiamonds,
    setFreeDiamonds,
    setUnreadTotal
  } = config;

  const prevNotificationsRef = useRef<Set<string>>(new Set());
  const isInitialMailRef = useRef(true);
  const prevDiamondsRef = useRef<number | null>(null);
  const isFetchingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 初始化记录已有 notifications ID 避免首次弹窗干扰
  useEffect(() => {
    if (notifications && notifications.length > 0 && isInitialMailRef.current) {
      notifications.forEach(n => prevNotificationsRef.current.add(n._id));
      isInitialMailRef.current = false;
    }
  }, [notifications]);

  useEffect(() => {
    if (diamonds !== undefined && prevDiamondsRef.current === null) {
      prevDiamondsRef.current = diamonds;
    }
  }, [diamonds]);

  // 核心同步逻辑
  const performSync = useCallback(async () => {
    const token = localStorage.getItem('token');
    if (!token || isFetchingRef.current) return;

    isFetchingRef.current = true;
    try {
      // 1. ✉️ 邮件箱 & 📢 系统通知轮询
      const mailRes = await fetch('/api/notifications', {
        headers: { Authorization: `Bearer ${token}` }
      });

      if (mailRes.ok) {
        const mailData = await mailRes.json();
        if (mailData.success && Array.isArray(mailData.notifications)) {
          const newList: any[] = mailData.notifications;
          const newUnreadCount = mailData.unreadCount || 0;

          // 检查是否有全新未读邮件
          if (!isInitialMailRef.current) {
            const newlyArrivedMails = newList.filter(
              m => !m.read && !prevNotificationsRef.current.has(m._id)
            );

            if (newlyArrivedMails.length > 0) {
              const latestMail = newlyArrivedMails[0];
              showSeaSaltToast(
                '信箱新消息 (Mailbox)',
                latestMail.title || latestMail.content || '您收到一封新邮件，请点击查看',
                '✉️'
              );
            }
          }

          // 更新缓存 Set
          const nextSet = new Set<string>();
          newList.forEach(m => nextSet.add(m._id));
          prevNotificationsRef.current = nextSet;
          isInitialMailRef.current = false;

          setNotifications?.(newList);
          setUnreadNotificationCount?.(newUnreadCount);
        }
      }

      // 2. 💎 钻石余额 & 聚合快取轮询
      const syncData = await userApi.syncUser({ silent: true });
      if (syncData && syncData.success) {
        const pD = syncData.paidDiamonds ?? syncData.rechargeDiamonds ?? 0;
        const fD = syncData.freeDiamonds ?? 0;
        const totalD = (pD + fD) || syncData.diamonds || 0;

        // 如果钻石发生变动，且非首次加载，弹出温馨提示框
        if (prevDiamondsRef.current !== null && totalD !== prevDiamondsRef.current) {
          const diff = totalD - prevDiamondsRef.current;
          if (diff > 0) {
            showSeaSaltToast('钻石变动提示', `获得 +${diff} 钻石！当前余额: ${totalD}`, '💎');
          }
        }
        prevDiamondsRef.current = totalD;

        setPaidDiamonds?.(pD);
        setFreeDiamonds?.(fD);
        setDiamonds?.(totalD);
        if (syncData.unreadTotal !== undefined) {
          setUnreadTotal?.(syncData.unreadTotal);
        }
      }

      // 3. 💬 频道/群聊高频轮询通知 (通过 CustomEvent 广播让 ChatHome 即时响应)
      window.dispatchEvent(new CustomEvent('smart_poll_chat_messages'));

    } catch (err) {
      // 静默轮询错误无需在控制台高亮抛框
    } finally {
      isFetchingRef.current = false;
    }
  }, [
    setNotifications,
    setUnreadNotificationCount,
    setDiamonds,
    setPaidDiamonds,
    setFreeDiamonds,
    setUnreadTotal
  ]);

  // 定时器调度与自适应频率策略 (Adaptive Interval)
  const scheduleNext = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (!enabled) return;

    // 当页面激活且获得焦点：3 秒高频轮询；切屏或后台：15 秒低频轮询
    const isTabActive = !document.hidden && document.hasFocus();
    const interval = isTabActive ? activeInterval : hiddenInterval;

    timerRef.current = setTimeout(async () => {
      await performSync();
      scheduleNext();
    }, interval);
  }, [enabled, activeInterval, hiddenInterval, performSync]);

  // 焦点与页面可见性感应事件
  useEffect(() => {
    if (!enabled) return;

    const handleFocusOrVisible = () => {
      // 恢复焦点/切回页面时，瞬间触发一次极速同步，随后重置 3 秒轮询节奏
      performSync();
      scheduleNext();
    };

    window.addEventListener('visibilitychange', handleFocusOrVisible);
    window.addEventListener('focus', handleFocusOrVisible);

    // 启动初始轮询
    scheduleNext();

    return () => {
      window.removeEventListener('visibilitychange', handleFocusOrVisible);
      window.removeEventListener('focus', handleFocusOrVisible);
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, [enabled, performSync, scheduleNext]);

  return { performSync };
}

export default useSmartPolling;
