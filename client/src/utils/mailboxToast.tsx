// client/src/utils/mailboxToast.tsx
// 站内邮件箱与私聊 Realtime 轻量吐司组件及跨模块去重调度

import React from 'react';
import toast from 'react-hot-toast';
import { Mail, MessageCircle, ShieldAlert, Users, X } from 'lucide-react';
import {
  buildDmRealtimeToastCopy,
  buildMailboxNotificationToastCopy,
  createRealtimeToastDedupeTracker,
  type MailboxToastCopy,
} from './mailboxHelpers';

const sharedToastDeduper = createRealtimeToastDedupeTracker(10_000, 200);

function renderToastIcon(kind: MailboxToastCopy['kind']): React.ReactNode {
  switch (kind) {
    case 'dm':
      return <MessageCircle className="w-4 h-4 text-sky-600 dark:text-sky-400" />;
    case 'friend':
      return <Users className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />;
    case 'warning':
      return <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400" />;
    default:
      return <Mail className="w-4 h-4 text-sky-600 dark:text-sky-400" />;
  }
}

function showInteractiveMailToast(copy: MailboxToastCopy, onAction: () => void): void {
  if (!sharedToastDeduper.shouldEmit(copy.dedupeKey)) {
    return;
  }

  toast.custom(
    (t) => (
      <div
        role="status"
        aria-live="polite"
        className={`pointer-events-auto w-[min(92vw,340px)] flex items-start gap-3 p-3 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200/90 dark:border-slate-700/80 shadow-lg transition-all duration-200 ${
          t.visible ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 -translate-y-2 scale-95'
        }`}
      >
        <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 mt-0.5">
          {renderToastIcon(copy.kind)}
        </div>

        <button
          type="button"
          onClick={() => {
            toast.dismiss(t.id);
            onAction();
          }}
          className="flex-1 min-w-0 text-left cursor-pointer"
        >
          <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
            {copy.title}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5 leading-snug">
            {copy.body}
          </p>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              toast.dismiss(t.id);
              onAction();
            }}
            className="min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-500/15 hover:bg-sky-100 dark:hover:bg-sky-500/25 transition cursor-pointer"
          >
            {copy.actionLabel}
          </button>
          <button
            type="button"
            onClick={() => toast.dismiss(t.id)}
            aria-label="关闭提醒"
            className="min-w-[26px] min-h-[26px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    ),
    {
      id: copy.dedupeKey,
      duration: 4200,
      position: 'top-right',
    }
  );
}

export function emitRealtimeMailToast(input: {
  id: string;
  type?: string | null;
  title?: string | null;
  message?: string | null;
  content?: string | null;
  metadata?: Record<string, unknown> | null;
}): void {
  const copy = buildMailboxNotificationToastCopy(input);
  showInteractiveMailToast(copy, () => {
    window.dispatchEvent(new CustomEvent('omnige:open-mailbox'));
  });
}

export function emitRealtimeFriendRequestToast(input: {
  friendshipId?: string | null;
  message?: string | null;
}): void {
  const fid = input.friendshipId ? String(input.friendshipId).trim() : '';
  const copy: MailboxToastCopy = {
    dedupeKey: fid ? `friend_req:${fid}` : `friend_req:generic:${Date.now()}`,
    title: '收到新的好友申请',
    body: (input.message || '').trim() || '点击打开信封邮件箱查看并处理',
    actionLabel: '查看',
    kind: 'friend',
  };
  showInteractiveMailToast(copy, () => {
    window.dispatchEvent(new CustomEvent('omnige:open-mailbox'));
  });
}

export function emitRealtimeDmToast(input: {
  messageId?: string | null;
  senderPersonaId?: string | null;
  senderName?: string | null;
  content?: string | null;
  isAudio?: boolean;
  isEmoji?: boolean;
  isRecalled?: boolean;
}): void {
  const copy = buildDmRealtimeToastCopy(input);
  const senderPid = input.senderPersonaId ? String(input.senderPersonaId).trim() : '';
  showInteractiveMailToast(copy, () => {
    if (senderPid) {
      window.dispatchEvent(
        new CustomEvent('omnige:navigate', {
          detail: { to: `/private-chat/${encodeURIComponent(senderPid)}` },
        })
      );
    } else {
      window.dispatchEvent(new CustomEvent('omnige:open-mailbox'));
    }
  });
}
