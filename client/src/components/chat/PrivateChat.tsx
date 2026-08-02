// client/src/components/chat/PrivateChat.tsx
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { auth } from '../../firebase/config';
import { type Message } from '../../services/api';
import { socketService } from '../../services/socket';
import { useFriend } from '../../contexts/FriendContext';
import AvatarFrame from '../common/AvatarFrame';
import LinkPreviewContainer from './LinkPreviewContainer';
import { Send, X, UserPlus, Lock, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { notificationService } from '../../services/Notification';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

interface Props {
  isOpen: boolean;
  targetPersonaId: string;
  targetPersonaName: string;
  targetPersonaAvatar?: string;
  targetPersonaNumber?: number;
  onClose: () => void;
}

const PrivateChat: React.FC<Props> = ({ 
  isOpen, 
  targetPersonaId, 
  targetPersonaName, 
  targetPersonaAvatar,
  targetPersonaNumber,
  onClose 
}) => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [isTargetTyping, setIsTargetTyping] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [isFriend, setIsFriend] = useState(false);
  const [isChecking, setIsChecking] = useState(true);
  const [currentPersona, setCurrentPersona] = useState<any>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const user = auth.currentUser;
  const { friends, sendRequest, checkFriendship } = useFriend();

  const privateRoomId = currentPersona && targetPersonaId
    ? [currentPersona._id, targetPersonaId].sort().join('-')
    : '';

  // 获取当前角色
  useEffect(() => {
    if (!isOpen) return;
    const fetchCurrentPersona = async () => {
      const token = localStorage.getItem('token');
      if (!token) return;
      try {
        const response = await fetch(`${API_BASE}/room/active-persona`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (data.activePersona) {
          setCurrentPersona(data.activePersona.personaId || data.activePersona);
        }
      } catch (error) {
        console.error('获取当前角色失败:', error);
      }
    };
    fetchCurrentPersona();
  }, [isOpen]);

  // 检查好友关系并加载消息 (利用服务端 API 权威校验)
  useEffect(() => {
    if (!isOpen || !targetPersonaId) return;

    let isMounted = true;
    setIsChecking(true);
    
    const verifyAndLoad = async () => {
      try {
        const token = localStorage.getItem('token');
        const response = await fetch(`${API_BASE}/private-chat/${targetPersonaId}/messages`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });

        if (response.ok) {
          const data = await response.json();
          if (isMounted) {
            setIsFriend(true);
            setMessages(data.messages || []);
            setIsChecking(false);
            setLoading(false);
          }
        } else if (response.status === 403 || response.status === 401) {
          if (isMounted) {
            setIsFriend(false);
            setIsChecking(false);
            setLoading(false);
          }
        } else {
          // 备用客户端列表校验
          const isF = (friends || []).some(f => f.friend && (
            String(f.friend.id || f.friend._id) === String(targetPersonaId)
          ));
          if (isMounted) {
            setIsFriend(isF);
            setIsChecking(false);
            setLoading(false);
          }
        }
      } catch (error) {
        console.warn('获取私聊消息失败:', error);
        if (isMounted) {
          const isF = (friends || []).some(f => f.friend && (
            String(f.friend.id || f.friend._id) === String(targetPersonaId)
          ));
          setIsFriend(isF);
          setIsChecking(false);
          setLoading(false);
        }
      }
    };

    verifyAndLoad();

    return () => {
      isMounted = false;
    };
  }, [isOpen, targetPersonaId, friends]);

  // Socket 订阅与进入私聊房间
  useEffect(() => {
    if (!isOpen || !isFriend || !privateRoomId || !currentPersona) return;

    notificationService.clearRoomUnread(privateRoomId);
    
    if (user) {
      socketService.joinRoom(privateRoomId, user.uid, currentPersona._id);
    }

    const handleNewMessage = (message: Message) => {
      setMessages(prev => prev.some(m => m._id === message._id) ? prev : [...prev, message]);
      notificationService.clearRoomUnread(privateRoomId);
    };

    const handleTyping = (data: any) => {
      if (data.roomId === privateRoomId && data.personaId === targetPersonaId) {
        setIsTargetTyping(data.isTyping);
      }
    };
    
    socketService.onNewMessage(handleNewMessage);
    socketService.on('user-typing', handleTyping);
    
    return () => {
      if (privateRoomId) {
        socketService.leaveRoom(privateRoomId);
      }
      socketService.offNewMessage(handleNewMessage);
      socketService.off('user-typing', handleTyping);
    };
  }, [isOpen, isFriend, privateRoomId, targetPersonaId, user, currentPersona]);

  // 监控本地输入框内容以触发 'typing' 事件
  useEffect(() => {
    if (!currentPersona || !privateRoomId) return;
    
    if (inputValue.trim().length > 0) {
      socketService.emit('typing', {
        roomId: privateRoomId,
        personaId: currentPersona._id,
        personaName: currentPersona.displayName || currentPersona.name,
        isTyping: true
      });
      
      const timer = setTimeout(() => {
        socketService.emit('typing', {
          roomId: privateRoomId,
          personaId: currentPersona._id,
          personaName: currentPersona.displayName || currentPersona.name,
          isTyping: false
        });
      }, 2000);
      
      return () => {
        clearTimeout(timer);
      };
    } else {
      socketService.emit('typing', {
        roomId: privateRoomId,
        personaId: currentPersona._id,
        personaName: currentPersona.displayName || currentPersona.name,
        isTyping: false
      });
    }
  }, [inputValue, currentPersona, privateRoomId]);

  // 滚动到底部
  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  const sendMessage = useCallback(() => {
    const uid = user?.uid || currentPersona?.userId;
    if (!inputValue.trim() || !isFriend || !currentPersona || !uid) return;
    setIsSending(true);
    socketService.sendMessage(privateRoomId, uid, currentPersona._id, inputValue.trim(), false);
    setInputValue('');
    setTimeout(() => setIsSending(false), 300);
  }, [inputValue, isFriend, currentPersona, user, privateRoomId]);

  const handleSendRequest = async () => {
    const name = currentPersona?.displayName || currentPersona?.name || '用户';
    await sendRequest(targetPersonaId, `你好，我是 ${name}，想和你成为好友`);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const filteredMessages = useMemo(() => {
    if (!searchQuery.trim()) return messages;
    const query = searchQuery.toLowerCase();
    return messages.filter(msg => 
      msg.content && typeof msg.content === 'string' && msg.content.toLowerCase().includes(query)
    );
  }, [messages, searchQuery]);

  if (!isOpen) return null;

  if (isChecking) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
        <div className="bg-white dark:bg-gray-900 rounded-2xl p-6">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-purple-500 mx-auto" />
        </div>
      </div>
    );
  }

  if (!isFriend) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
        <div className="w-full max-w-md bg-white dark:bg-gray-900 rounded-2xl overflow-hidden">
          <div className="flex items-center gap-3 p-4 border-b border-gray-200 dark:border-gray-700">
            <button onClick={onClose} className="p-1 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800">
              <X className="w-5 h-5 text-gray-500" />
            </button>
            <AvatarFrame avatarUrl={targetPersonaAvatar || ''} frameName={null} size="md" />
            <div>
              <div className="flex items-center gap-1">
                <h2 className="font-medium text-gray-900 dark:text-white">{targetPersonaName}</h2>
                {targetPersonaNumber && (
                  <span className="text-xs text-gray-400">#{targetPersonaNumber}</span>
                )}
              </div>
              <p className="text-xs text-gray-400">还不是好友</p>
            </div>
          </div>
          <div className="p-8 text-center">
            <Lock className="w-16 h-16 text-gray-400 mx-auto mb-4" />
            <p className="text-gray-500 dark:text-gray-400 mb-6">
              需要先添加 {targetPersonaName} 为好友才能开始私聊
            </p>
            <button
              onClick={handleSendRequest}
              className="px-6 py-2.5 bg-gradient-to-r from-purple-500 to-pink-500 text-white rounded-xl hover:shadow-lg transition-all"
            >
              <UserPlus className="w-4 h-4 inline mr-2" />
              添加好友
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
      <div className="w-full max-w-md h-[500px] bg-white dark:bg-gray-900 rounded-2xl shadow-xl flex flex-col overflow-hidden">
        {/* 头部 - 只显示角色信息 */}
        <div className="flex items-center gap-3 p-4 border-b border-gray-200 dark:border-gray-700 bg-white/90 dark:bg-gray-800/90 flex-shrink-0">
          <button onClick={onClose} className="p-1 rounded-full hover:bg-gray-100 dark:hover:bg-gray-700">
            <X className="w-5 h-5 text-gray-500" />
          </button>
          <AvatarFrame avatarUrl={targetPersonaAvatar || ''} frameName={null} size="md" />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1">
              <h2 className="font-medium text-gray-900 dark:text-white truncate">{targetPersonaName}</h2>
              {targetPersonaNumber && (
                <span className="text-xs text-gray-400">#{targetPersonaNumber}</span>
              )}
            </div>
            <p className="text-xs text-green-600 dark:text-green-400">好友 · 在线</p>
          </div>
          <button 
            onClick={() => {
              setShowSearchBar(!showSearchBar);
              if (showSearchBar) setSearchQuery('');
            }} 
            className={`p-1.5 rounded-full transition ${showSearchBar ? 'bg-purple-100 dark:bg-purple-950/30 text-purple-600 dark:text-purple-400' : 'hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400'}`}
            title="搜索历史消息"
          >
            <Search className="w-5 h-5" />
          </button>
        </div>

        {/* 局部搜索栏 */}
        {showSearchBar && (
          <div className="px-4 py-2 bg-gray-50 dark:bg-gray-800 border-b border-gray-150 dark:border-gray-800 flex items-center gap-2 flex-shrink-0 animate-fadeIn">
            <Search className="w-4 h-4 text-gray-400 flex-shrink-0" />
            <input 
              type="text" 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="在私聊记录中搜索..." 
              className="flex-1 bg-transparent border-none outline-none text-xs text-gray-700 dark:text-gray-200"
              autoFocus
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery('')} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200">
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        )}

        {/* 消息列表 */}
        <div ref={messagesContainerRef} className="flex-1 overflow-y-auto p-3 space-y-3">
          {loading ? (
            <div className="flex justify-center py-12">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-purple-500" />
            </div>
          ) : filteredMessages.length === 0 ? (
            <div className="text-center py-12 text-gray-400 dark:text-gray-500">
              <svg className="w-16 h-16 mx-auto mb-3 text-gray-300 dark:text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
              </svg>
              <p>{searchQuery ? '没有找到匹配的历史消息' : `开始和 ${targetPersonaName} 聊天吧`}</p>
            </div>
          ) : (
            <>
              {filteredMessages.map((msg) => {
                const senderPersonaId = typeof msg.personaId === 'object' && msg.personaId !== null
                  ? (msg.personaId._id || msg.personaId.id)
                  : msg.personaId;
                const myPersonaId = currentPersona?._id || currentPersona?.id;
                const isSelf = !!(senderPersonaId && myPersonaId && String(senderPersonaId) === String(myPersonaId));
                const urls = (msg.content && typeof msg.content === 'string') ? (msg.content.match(/https?:\/\/[^\s]+/g) || []) : [];
                return (
                  <div key={msg._id} className={`flex ${isSelf ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[75%] px-3 py-2 rounded-2xl ${
                      isSelf 
                        ? 'bg-purple-500 text-white rounded-br-sm' 
                        : 'bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white rounded-bl-sm'
                    }`}>
                      <div className="text-sm whitespace-pre-wrap break-words">{msg.content}</div>
                      {urls.length > 0 && (
                        <div className="mt-1">
                          <LinkPreviewContainer urls={urls} isSelf={isSelf} />
                        </div>
                      )}
                      <div className={`text-[10px] mt-1 ${isSelf ? 'text-purple-200' : 'text-gray-400'}`}>
                        {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </>
          )}
        </div>

        {/* 正在输入状态 & 输入框 */}
        {isTargetTyping && (
          <div className="px-4 py-1.5 text-[11px] text-purple-600 dark:text-purple-400 flex items-center gap-1.5 bg-purple-500/5 dark:bg-purple-500/10 border-t border-purple-500/10 flex-shrink-0">
            <div className="flex gap-1">
              <span className="w-1.5 h-1.5 bg-purple-500 dark:bg-purple-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
              <span className="w-1.5 h-1.5 bg-purple-500 dark:bg-purple-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
              <span className="w-1.5 h-1.5 bg-purple-500 dark:bg-purple-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
            </div>
            <span>{targetPersonaName} 正在输入...</span>
          </div>
        )}
        <div className="p-3 border-t border-gray-200 dark:border-gray-700 bg-white/95 dark:bg-gray-800/95 flex-shrink-0">
          <div className="flex gap-2">
            <input
              ref={inputRef}
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={`发给 ${targetPersonaName}...`}
              className="flex-1 px-4 py-2 rounded-full bg-gray-100 dark:bg-gray-700 focus:ring-2 focus:ring-purple-500 outline-none text-sm"
              maxLength={2000}
              autoFocus
            />
            <button
              onClick={sendMessage}
              disabled={!inputValue.trim() || isSending}
              className={`p-2 rounded-full transition-all ${
                inputValue.trim() && !isSending
                  ? 'bg-purple-500 text-white hover:bg-purple-600 active:scale-95'
                  : 'bg-gray-300 dark:bg-gray-700 text-gray-400 cursor-not-allowed'
              }`}
            >
              {isSending ? (
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <Send className="w-5 h-5" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PrivateChat;