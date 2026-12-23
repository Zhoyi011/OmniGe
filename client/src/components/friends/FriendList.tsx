// client/src/components/friends/FriendList.tsx
import React, { useState, useEffect } from 'react';
import { useFriend } from '../../contexts/FriendContext';
import { useAppData } from '../../contexts/AppDataContext';
import { useCropDraft } from '../../contexts/CropDraftContext';
import AvatarFrame from '../common/AvatarFrame';
import { RoleIdentityBadges } from '../common/RoleBadge';
import AISettings, { AI_SETTINGS_DRAFT_KEY, AI_SETTINGS_CROP_SCOPE } from '../chat/AISettings';
import AddFriendModal from './AddFriendModal';
import FriendRequests from './FriendRequests';
import { OFFICIAL_WEIMING_PERSONA_ID } from '../../services/friendApi';
import { useI18n } from '../../i18n/I18nContext';
import {
  Search,
  Users,
  MessageCircle,
  Trash2,
  RefreshCw,
  X,
  Bot,
  Plus,
  UserPlus,
  BellRing,
} from 'lucide-react';

export interface FriendListProps {
  onSelectFriend: (
    personaId: string,
    personaName: string,
    personaAvatar?: string,
    personaNumber?: number
  ) => void;
  onClose?: () => void;
}

const FriendList: React.FC<FriendListProps> = ({ onSelectFriend, onClose }) => {
  const {
    friends,
    unreadCount: requestCount,
    dmUnreadByPersona,
    lastDmByPersona,
    loading,
    fetchFriends,
    removeFriend,
  } = useFriend();
  const { userInfo } = useAppData();
  const { t } = useI18n();
  const { getDraft, hasCropResult, clearDraft } = useCropDraft();
  const [searchTerm, setSearchTerm] = useState('');
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [showAddFriend, setShowAddFriend] = useState(false);
  const [showRequests, setShowRequests] = useState(false);
  const [showCreateAiModal, setShowCreateAiModal] = useState<boolean>(() => {
    const draft = getDraft<{ isOpen?: boolean; mode?: string }>(AI_SETTINGS_DRAFT_KEY);
    return Boolean((draft?.isOpen && draft?.mode === 'create') || hasCropResult(AI_SETTINGS_CROP_SCOPE));
  });

  useEffect(() => {
    const draft = getDraft<{ isOpen?: boolean; mode?: string }>(AI_SETTINGS_DRAFT_KEY);
    if ((draft?.isOpen && draft?.mode === 'create') || hasCropResult(AI_SETTINGS_CROP_SCOPE)) {
      setShowCreateAiModal(true);
    }
  }, [getDraft, hasCropResult]);

  const filteredFriends = friends.filter((f) => {
    const name = f.friend?.displayName || f.friend?.name || '';
    const code = f.friend?.friendCode || '';
    const q = searchTerm.trim().toLowerCase();
    return !q || name.toLowerCase().includes(q) || code.toLowerCase().includes(q);
  });

  const aiContacts = filteredFriends.filter((f) => f.friend?.category === 'ai');
  const humanContacts = filteredFriends.filter((f) => f.friend?.category !== 'ai');

  const handleConfirmRemove = async (rowKey: string, friendPersonaId: string, myPersonaId?: string) => {
    setRemovingId(rowKey);
    await removeFriend(friendPersonaId, myPersonaId);
    setRemovingId(null);
    setConfirmRemoveId(null);
  };

  const renderContactRow = (friend: (typeof filteredFriends)[number]) => {
    const displayName = friend.friend.displayName || friend.friend.name;
    const fid = friend.friend.id || friend.friend._id;
    const rowKey = String(friend.id || fid);
    const isConfirming = confirmRemoveId === rowKey;
    const unreadDm = dmUnreadByPersona[fid] || 0;
    const lastDm = lastDmByPersona[fid];
    const isDefaultOrSelfAi =
      fid === OFFICIAL_WEIMING_PERSONA_ID ||
      (friend.friend.category === 'ai' &&
        friend.friend.userId &&
        friend.friend.userId === userInfo?._id &&
        String(friend.id).startsWith('ai-contact-'));
    const frameName =
      friend.friend.avatarFrame ||
      (typeof friend.friend.equipped?.avatarFrame === 'object'
        ? friend.friend.equipped?.avatarFrame?.image ||
          friend.friend.equipped?.avatarFrame?.name ||
          null
        : friend.friend.equipped?.avatarFrame || null);

    return (
      <div
        key={rowKey}
        className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-3.5 py-2.5 hover:bg-sky-50/50 dark:hover:bg-slate-800/60 transition"
      >
        <div
          className="flex items-center gap-3 flex-1 min-w-[180px] cursor-pointer"
          onClick={() =>
            onSelectFriend(
              fid,
              displayName,
              friend.friend.avatar,
              friend.friend.sameNameNumber ?? undefined
            )
          }
        >
          <div className="relative shrink-0">
            <AvatarFrame
              avatarUrl={friend.friend.avatar || ''}
              frameName={frameName}
              size="md"
            />
            {unreadDm > 0 && (
              <span className="absolute -top-1 -right-1 bg-rose-500 text-white text-[10px] font-bold min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center border-2 border-white dark:border-slate-900">
                {unreadDm > 99 ? '99+' : unreadDm}
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-semibold text-sm text-slate-800 dark:text-slate-100 truncate">
                {displayName}
              </span>
              <RoleIdentityBadges
                category={friend.friend.category}
                roleMode={friend.friend.roleMode}
                aiOrigin={friend.friend.aiOrigin}
                instanceNumber={friend.friend.instanceNumber}
                sameNameNumber={friend.friend.sameNameNumber}
              />
              {friend.friend.friendCode && (
                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono shrink-0">
                  {friend.friend.friendCode}
                </span>
              )}
            </div>
            {lastDm?.content ? (
              <p className="text-xs text-sky-600 dark:text-sky-400 truncate mt-0.5">
                {lastDm.content}
              </p>
            ) : friend.friend.signature ? (
              <p
                className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5"
                title={friend.friend.signature}
              >
                {friend.friend.signature}
              </p>
            ) : (
              <p className="text-[11px] text-slate-400 dark:text-slate-500 italic mt-0.5">
                {friend.friend.category === 'ai' ? t('friends.aiChatHint') : t('friends.noSignature')}
              </p>
            )}
          </div>
        </div>

        {isConfirming ? (
          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            <button
              type="button"
              onClick={() => void handleConfirmRemove(rowKey, fid, friend.myPersonaId)}
              disabled={removingId === rowKey}
              className="min-h-[40px] px-3 rounded-lg bg-rose-500 hover:bg-rose-600 text-white text-xs font-semibold whitespace-nowrap disabled:opacity-50"
            >
              {removingId === rowKey ? t('friends.removing') : t('friends.confirmRemove')}
            </button>
            <button
              type="button"
              onClick={() => setConfirmRemoveId(null)}
              className="min-h-[40px] px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-medium whitespace-nowrap"
            >
              {t('common.cancel')}
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() =>
                onSelectFriend(
                  fid,
                  displayName,
                  friend.friend.avatar,
                  friend.friend.sameNameNumber ?? undefined
                )
              }
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-900/30 transition"
              title={t('friends.startChat')}
              aria-label={t('friends.startChat')}
            >
              <MessageCircle className="w-5 h-5" />
            </button>
            {!isDefaultOrSelfAi && (
              <button
                type="button"
                onClick={() => setConfirmRemoveId(rowKey)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/30 transition"
                title={t('friends.removeFriend')}
                aria-label={t('friends.removeFriend')}
              >
                <Trash2 className="w-5 h-5" />
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex-1 h-full min-h-0 flex flex-col bg-white dark:bg-slate-900 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2 min-w-0 truncate">
          <Users className="w-5 h-5 text-sky-500 shrink-0" />
          <span className="truncate">{t('friends.listTitle', { count: friends.length })}</span>
        </h2>
        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => setShowAddFriend(true)}
            className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-sky-50 dark:bg-sky-950/50 text-sky-600 dark:text-sky-300 border border-sky-200 dark:border-sky-800/70 hover:bg-sky-100 text-xs font-semibold flex items-center gap-1 whitespace-nowrap transition"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>添加好友</span>
          </button>
          <button
            type="button"
            onClick={() => setShowRequests(true)}
            className="relative min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold flex items-center gap-1 whitespace-nowrap transition"
          >
            <BellRing className="w-3.5 h-3.5 text-sky-500" />
            <span>申请</span>
            {requestCount > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] leading-none rounded-full bg-rose-500 text-white font-bold">
                {requestCount > 99 ? '99+' : requestCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setShowCreateAiModal(true)}
            className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-cyan-500 hover:opacity-95 text-white text-xs font-semibold flex items-center gap-1 shadow-sm whitespace-nowrap transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('friends.createAi')}</span>
          </button>
          <button
            type="button"
            onClick={() => void fetchFriends()}
            disabled={loading}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            title={t('friends.refreshList')}
            aria-label={t('friends.refreshList')}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-sky-500' : ''}`} />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              aria-label={t('common.close')}
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      <div className="p-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder={t('friends.searchPlaceholder')}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 text-base sm:text-sm outline-none focus:ring-2 focus:ring-sky-500"
          />
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto">
        {loading && friends.length === 0 ? (
          <div className="text-center py-12 text-sm text-slate-400">{t('friends.syncing')}</div>
        ) : filteredFriends.length === 0 ? (
          <div className="text-center py-12 px-4 text-sm text-slate-500 dark:text-slate-400">
            {searchTerm.trim() ? t('friends.noMatches') : t('friends.empty')}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {aiContacts.length > 0 && (
              <div>
                <div className="px-4 py-2 bg-sky-50/70 dark:bg-sky-950/30 text-[11px] font-bold text-sky-700 dark:text-sky-300 flex items-center gap-1.5">
                  <Bot className="w-3.5 h-3.5" />
                  <span>{t('friends.aiGroup', { count: aiContacts.length })}</span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {aiContacts.map(renderContactRow)}
                </div>
              </div>
            )}

            {humanContacts.length > 0 && (
              <div>
                <div className="px-4 py-2 bg-slate-50 dark:bg-slate-800/50 text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5" />
                  <span>{t('friends.humanGroup', { count: humanContacts.length })}</span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {humanContacts.map(renderContactRow)}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <AddFriendModal isOpen={showAddFriend} onClose={() => setShowAddFriend(false)} />

      <FriendRequests
        isOpen={showRequests}
        onClose={() => setShowRequests(false)}
        onAccept={(pid, pname, pavatar) => {
          setShowRequests(false);
          onSelectFriend(pid, pname, pavatar);
        }}
        onMessage={(pid, pname, pavatar) => {
          setShowRequests(false);
          onSelectFriend(pid, pname, pavatar);
        }}
      />

      {showCreateAiModal && (
        <AISettings
          aiPersona={null}
          mode="create"
          onClose={() => {
            clearDraft(AI_SETTINGS_DRAFT_KEY);
            setShowCreateAiModal(false);
          }}
          onSaved={(saved) => {
            clearDraft(AI_SETTINGS_DRAFT_KEY);
            setShowCreateAiModal(false);
            void fetchFriends();
            const targetId = saved.linkedPersonaId || saved._id;
            if (targetId) {
              onSelectFriend(targetId, saved.name, saved.avatar, saved.instanceNumber ?? undefined);
            }
          }}
        />
      )}
    </div>
  );
};

export default FriendList;