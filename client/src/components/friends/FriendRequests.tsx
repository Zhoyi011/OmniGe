// client/src/components/friends/FriendRequests.tsx
import React, { useMemo, useState } from 'react';
import { useFriend } from '../../contexts/friendContextShared';
import { useAppData } from '../../contexts/appDataContextShared';
import AvatarFrame from '../common/AvatarFrame';
import { RoleIdentityBadges } from '../common/RoleBadge';
import { useI18n } from '../../i18n/i18nContextShared';
import { Check, X, Clock, UserPlus, MessageCircle, RefreshCw, Undo2 } from 'lucide-react';
import type { FriendRequest } from '../../contexts/appDataContextShared';

export interface FriendRequestsProps {
  isOpen?: boolean;
  onClose: () => void;
  onAccept?: (personaId: string, personaName: string, personaAvatar?: string) => void;
  onMessage?: (personaId: string, personaName: string, personaAvatar?: string) => void;
}

const FriendRequests: React.FC<FriendRequestsProps> = ({
  isOpen,
  onClose,
  onAccept,
  onMessage,
}) => {
  const {
    requests,
    outgoingRequests,
    loading,
    fetchRequests,
    acceptRequest,
    rejectRequest,
    cancelRequest,
  } = useFriend();
  const { personas } = useAppData();
  const { t } = useI18n();
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'incoming' | 'outgoing'>('incoming');

  const myPersonaNameById = useMemo(() => {
    const map = new Map<string, string>();
    (personas || []).forEach((p) => {
      const pid = String(p._id || '');
      if (pid) map.set(pid, p.displayName || p.name || '我的角色');
    });
    return map;
  }, [personas]);

  if (isOpen === false) return null;

  const handleAccept = async (request: FriendRequest, openChatAfter = false) => {
    const reqId = request.id || request._id;
    if (!reqId) return;
    setProcessingId(reqId);
    const success = await acceptRequest(reqId);
    setProcessingId(null);
    if (success) {
      const pid = request.fromPersona?.id || request.fromPersona?._id;
      const pname = request.fromPersona?.displayName || request.fromPersona?.name || '';
      const pavatar = request.fromPersona?.avatar;
      if (openChatAfter && onMessage && pid) {
        onMessage(pid, pname, pavatar);
      } else if (onAccept && pid) {
        onAccept(pid, pname, pavatar);
      }
    }
  };

  const handleReject = async (requestId: string) => {
    setProcessingId(requestId);
    await rejectRequest(requestId);
    setProcessingId(null);
  };

  const handleCancel = async (requestId: string) => {
    setProcessingId(requestId);
    await cancelRequest(requestId);
    setProcessingId(null);
  };

  const formatTime = (dateStr: string) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);

    if (minutes < 1) return t('friends.justNow');
    if (minutes < 60) return t('friends.minutesAgo', { n: minutes });
    if (hours < 24) return t('friends.hoursAgo', { n: hours });
    if (days < 7) return t('friends.daysAgo', { n: days });
    return date.toLocaleDateString();
  };

  const content = (
    <div className="flex-1 h-full min-h-0 flex flex-col bg-white dark:bg-slate-900 overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2 min-w-0 truncate">
          <UserPlus className="w-5 h-5 text-sky-500 shrink-0" />
          <span className="truncate">{t('friends.requestsTitle', { count: requests.length })}</span>
        </h2>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => void fetchRequests()}
            disabled={loading}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            title={t('friends.refreshRequests')}
            aria-label={t('friends.refreshRequests')}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-sky-500' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            aria-label={t('common.close')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* 收到的 / 我发出的 页签 */}
      <div className="flex border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 shrink-0">
        <button
          type="button"
          onClick={() => setActiveTab('incoming')}
          className={`flex-1 py-2.5 text-xs font-semibold transition relative ${
            activeTab === 'incoming'
              ? 'text-sky-600 dark:text-sky-400'
              : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
          }`}
        >
          收到的申请 ({requests.length})
          {activeTab === 'incoming' && (
            <div className="absolute bottom-0 left-1/4 right-1/4 h-0.5 bg-sky-500 rounded-full" />
          )}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('outgoing')}
          className={`flex-1 py-2.5 text-xs font-semibold transition relative ${
            activeTab === 'outgoing'
              ? 'text-sky-600 dark:text-sky-400'
              : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
          }`}
        >
          我发出的 ({outgoingRequests.length})
          {activeTab === 'outgoing' && (
            <div className="absolute bottom-0 left-1/4 right-1/4 h-0.5 bg-sky-500 rounded-full" />
          )}
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
        {activeTab === 'incoming' ? (
          loading && requests.length === 0 ? (
            <div className="text-center py-12 text-sm text-slate-400">{t('friends.loadingRequests')}</div>
          ) : requests.length === 0 ? (
            <div className="text-center py-12 px-4 text-sm text-slate-500 dark:text-slate-400">
              {t('friends.noRequests')}
            </div>
          ) : (
            requests.map((request) => {
              const reqId = request.id || request._id;
              const displayName = request.fromPersona.displayName || request.fromPersona.name;
              const targetName = request.toPersonaId
                ? myPersonaNameById.get(String(request.toPersonaId))
                : undefined;
              const frameName =
                request.fromPersona.avatarFrame ||
                (typeof request.fromPersona.equipped?.avatarFrame === 'object'
                  ? request.fromPersona.equipped?.avatarFrame?.image ||
                    request.fromPersona.equipped?.avatarFrame?.name ||
                    null
                  : request.fromPersona.equipped?.avatarFrame || null);

              return (
                <div
                  key={reqId}
                  className="p-3.5 sm:p-4 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3 flex-1 min-w-0">
                      <AvatarFrame
                        avatarUrl={request.fromPersona.avatar || ''}
                        frameName={frameName}
                        size="md"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                            {displayName}
                          </span>
                          <RoleIdentityBadges
                            category={request.fromPersona.category}
                            roleMode={request.fromPersona.roleMode}
                            aiOrigin={request.fromPersona.aiOrigin}
                            instanceNumber={request.fromPersona.instanceNumber}
                            sameNameNumber={request.fromPersona.sameNameNumber}
                          />
                          {targetName && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/50 text-sky-600 dark:text-sky-300 border border-sky-200/70 dark:border-sky-800/60">
                              申请添加：{targetName}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 break-words">
                          {request.message}
                        </p>
                        <div className="flex items-center gap-1.5 mt-1.5 text-[11px] text-slate-400">
                          <Clock className="w-3 h-3" />
                          {formatTime(request.createdAt)}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleAccept(request, false)}
                        disabled={processingId === reqId}
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-50 transition"
                        title={t('friends.accept')}
                        aria-label={t('friends.accept')}
                      >
                        {processingId === reqId ? (
                          <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        ) : (
                          <Check className="w-5 h-5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleReject(reqId)}
                        disabled={processingId === reqId}
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-600 disabled:opacity-50 transition"
                        title={t('friends.reject')}
                        aria-label={t('friends.reject')}
                      >
                        <X className="w-5 h-5" />
                      </button>
                      {onMessage && (
                        <button
                          type="button"
                          onClick={() => void handleAccept(request, true)}
                          disabled={processingId === reqId}
                          className="min-h-[44px] px-3 flex items-center justify-center gap-1 rounded-xl bg-sky-500 text-white hover:bg-sky-600 disabled:opacity-50 transition text-xs font-semibold whitespace-nowrap"
                          title="同意并立即私聊"
                        >
                          <MessageCircle className="w-4 h-4" />
                          <span>同意并私聊</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )
        ) : outgoingRequests.length === 0 ? (
          <div className="text-center py-12 px-4 text-sm text-slate-500 dark:text-slate-400">
            暂无已发出且待确认的好友申请
          </div>
        ) : (
          outgoingRequests.map((req) => {
            const target = req.toPersona;
            const targetName = target.displayName || target.name;
            const senderName =
              req.fromPersona?.displayName ||
              req.fromPersona?.name ||
              myPersonaNameById.get(req.fromPersonaId) ||
              '我的角色';
            const frameName =
              target.avatarFrame ||
              (typeof target.equipped?.avatarFrame === 'object'
                ? target.equipped?.avatarFrame?.image || target.equipped?.avatarFrame?.name || null
                : target.equipped?.avatarFrame || null);

            return (
              <div
                key={req.id}
                className="p-3.5 sm:p-4 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    <AvatarFrame avatarUrl={target.avatar || ''} frameName={frameName} size="md" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                          {targetName}
                        </span>
                        <RoleIdentityBadges
                          category={target.category}
                          roleMode={target.roleMode}
                          aiOrigin={target.aiOrigin}
                          instanceNumber={target.instanceNumber}
                          sameNameNumber={target.sameNameNumber}
                        />
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                          发起角色：{senderName}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 break-words">
                        {req.message}
                      </p>
                      <div className="flex items-center gap-1.5 mt-1.5 text-[11px] text-amber-500">
                        <Clock className="w-3 h-3" />
                        <span>等待对方确认 · {formatTime(req.createdAt)}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-end shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCancel(req.id)}
                      disabled={processingId === req.id}
                      className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium flex items-center gap-1.5 transition disabled:opacity-50"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      <span>撤回申请</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  if (isOpen === true) {
    return (
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-sm"
        onClick={onClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="relative w-full max-w-md sm:max-w-lg h-[82dvh] sm:h-[640px] max-h-[88dvh] flex flex-col bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden"
        >
          {content}
        </div>
      </div>
    );
  }

  return content;
};

export default FriendRequests;