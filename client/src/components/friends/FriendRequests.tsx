// client/src/components/friends/FriendRequests.tsx
import React, { useState } from 'react';
import { useFriend } from '../../contexts/FriendContext';
import AvatarFrame from '../common/AvatarFrame';
import { RoleIdentityBadges } from '../common/RoleBadge';
import { useI18n } from '../../i18n/I18nContext';
import { Check, X, Clock, UserPlus, MessageCircle, RefreshCw } from 'lucide-react';

interface FriendRequestsProps {
  onClose: () => void;
  onAccept?: (personaId: string, personaName: string, personaAvatar?: string) => void;
  onMessage?: (personaId: string, personaName: string, personaAvatar?: string) => void;
}

const FriendRequests: React.FC<FriendRequestsProps> = ({ onClose, onAccept, onMessage }) => {
  const { requests, loading, fetchRequests, acceptRequest, rejectRequest } = useFriend();
  const { t } = useI18n();
  const [processingId, setProcessingId] = useState<string | null>(null);

  const handleAccept = async (request: any) => {
    setProcessingId(request.id);
    const success = await acceptRequest(request.id);
    setProcessingId(null);
    if (success && onAccept) {
      onAccept(
        request.fromPersona.id,
        request.fromPersona.displayName || request.fromPersona.name,
        request.fromPersona.avatar
      );
    }
  };

  const handleReject = async (requestId: string) => {
    setProcessingId(requestId);
    await rejectRequest(requestId);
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

  return (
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

      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
        {loading && requests.length === 0 ? (
          <div className="text-center py-12 text-sm text-slate-400">{t('friends.loadingRequests')}</div>
        ) : requests.length === 0 ? (
          <div className="text-center py-12 px-4 text-sm text-slate-500 dark:text-slate-400">
            {t('friends.noRequests')}
          </div>
        ) : (
          requests.map((request) => {
            const displayName = request.fromPersona.displayName || request.fromPersona.name;
            const frameName =
              request.fromPersona.avatarFrame ||
              (typeof request.fromPersona.equipped?.avatarFrame === 'object'
                ? request.fromPersona.equipped?.avatarFrame?.image ||
                  request.fromPersona.equipped?.avatarFrame?.name ||
                  null
                : request.fromPersona.equipped?.avatarFrame || null);

            return (
              <div
                key={request.id}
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
                      onClick={() => void handleAccept(request)}
                      disabled={processingId === request.id}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-50 transition"
                      title={t('friends.accept')}
                      aria-label={t('friends.accept')}
                    >
                      {processingId === request.id ? (
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <Check className="w-5 h-5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReject(request.id)}
                      disabled={processingId === request.id}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-600 disabled:opacity-50 transition"
                      title={t('friends.reject')}
                      aria-label={t('friends.reject')}
                    >
                      <X className="w-5 h-5" />
                    </button>
                    {onMessage && (
                      <button
                        type="button"
                        onClick={() =>
                          onMessage(
                            request.fromPersona.id,
                            displayName,
                            request.fromPersona.avatar
                          )
                        }
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-sky-500 text-white hover:bg-sky-600 transition"
                        title={t('friends.startChat')}
                        aria-label={t('friends.startChat')}
                      >
                        <MessageCircle className="w-5 h-5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export default FriendRequests;