// client/src/components/chat/ChatInput.tsx
import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { EmojiPicker } from '../emoji/EmojiPicker';
import { simplifiedToTraditional, traditionalToSimplified } from '../../services/translateApi';
import { useKeyboardHeight } from '../../hooks/useKeyboardHeight';
import { useResponsive } from '../../hooks/useResponsive';
import type { Persona } from '../../services/api';
import AvatarFrame from '../common/AvatarFrame';
import { GiftModal } from '../gift/GiftModal';
import { RedPacketModal } from '../redpacket/RedPacketModal';
import toast from 'react-hot-toast';
import { Gift, Music2, Send, Mic, Loader2, Coins, Sparkles, Plus, X, Languages, Smile, Bot, Drama, User, UserPlus, Image as ImageIcon } from 'lucide-react';
import EmojiPickerReact from 'emoji-picker-react';
import { shopApi } from '../../services/api';
import { supabase } from '../../lib/supabase';
import { type RoomAiMember } from '../../services/groupAiService';
import { RoleIdentityBadges } from '../common/RoleBadge';
import { useI18n } from '../../i18n/I18nContext';
import { prependMentionWithoutDuplicate } from '../../utils/mentionHelper';
import { formatPersonaNameWithNumber } from '../../utils/personaNumber';
import { ensurePermission } from '../../services/permissionService';

interface ChatInputProps {
  onSendMessage: (
    content: string,
    isAction: boolean,
    personaId?: string,
    isEmoji?: boolean,
    emojiId?: string,
    speakerMode?: 'character' | 'self'
  ) => void;
  onSendAudio?: (audioBlob: Blob, duration: number) => Promise<void>;
  onSendImage?: (file: File) => Promise<void>;
  onOpenMusicSearch?: () => void;
  disabled?: boolean;
  placeholder?: string;
  roomId?: string | null;
  selectedPersona?: Persona | null;
  roomPersonas?: Persona[];
  onSwitchPersona?: (persona: Persona) => void;
  onLoadRoomPersonas?: () => void;
  onApplyNewPersona?: () => void;
  aiSuggestion?: string | null;
  onUseSuggestion?: () => void;
  onGetSuggest?: () => void;
  onTyping?: (isTyping: boolean) => void;
  speakerMode?: 'character' | 'self';
  onSpeakerModeChange?: (mode: 'character' | 'self') => void;
  roomAiMembers?: RoomAiMember[];
  aiThinkingNames?: string[];
  pendingReplyMention?: { token: number; name: string } | null;
}

interface MentionableMember {
  _id: string;
  displayName: string;
  insertText?: string;
  avatar?: string;
  title?: string;
  role?: string;
  isAi?: boolean;
  category?: 'public' | 'original' | 'ai' | string;
  roleMode?: 'normal' | 'oc' | string;
  aiOrigin?: 'public' | 'original' | string | null;
  instanceNumber?: number | null;
  sameNameNumber?: number | null;
}

const getFrameNameFromUrl = (url: any): string | null => {
  if (!url) return null;
  let urlStr = '';
  if (typeof url === 'string') {
    urlStr = url;
  } else if (typeof url === 'object') {
    urlStr = url.image || url.name || '';
  }
  if (!urlStr || typeof urlStr !== 'string') return null;
  if (urlStr.includes('/') || urlStr.includes('http')) {
    return urlStr;
  }
  return urlStr.toLowerCase();
};

const ChatInput: React.FC<ChatInputProps> = ({ 
  onSendMessage, 
  onSendAudio,
  onSendImage,
  onOpenMusicSearch,
  disabled = false, 
  placeholder,
  roomId,
  selectedPersona,
  roomPersonas = [],
  onSwitchPersona,
  onLoadRoomPersonas,
  onApplyNewPersona,
  aiSuggestion,
  onUseSuggestion,
  onGetSuggest,
  onTyping,
  speakerMode = 'character',
  onSpeakerModeChange,
  roomAiMembers = [],
  aiThinkingNames = [],
  pendingReplyMention = null,
}) => {
  const { isMobile } = useResponsive();
  const { t } = useI18n();
  const [inputValue, setInputValue] = useState('');
  const lastReplyMentionTokenRef = useRef<number | null>(null);
  
  // 监听输入内容，触发正在输入状态
  useEffect(() => {
    if (!onTyping || !roomId) return;
    
    if (inputValue.trim().length > 0) {
      onTyping(true);
      const timer = setTimeout(() => {
        onTyping(false);
      }, 2000);
      return () => clearTimeout(timer);
    } else {
      onTyping(false);
    }
  }, [inputValue, onTyping, roomId]);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showTextEmojiPicker, setShowTextEmojiPicker] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [sendAnimation, setSendAnimation] = useState(false);
  const [showPersonaSwitch, setShowPersonaSwitch] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const imageFileInputRef = useRef<HTMLInputElement>(null);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  
  // 更多菜单状态
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  
  // 礼物/红包相关状态
  const [showGiftModal, setShowGiftModal] = useState(false);
  const [showRedPacketModal, setShowRedPacketModal] = useState(false);
  const [selectedItemForGift, setSelectedItemForGift] = useState<{ id: string; name: string; image: string; price: number } | null>(null);
  const [userItems, setUserItems] = useState<any[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  
  // 录音相关
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  
  // @ 提及相关状态
  const [showMentionPanel, setShowMentionPanel] = useState(false);
  const [mentionList, setMentionList] = useState<MentionableMember[]>([]);
  const [cursorPosition, setCursorPosition] = useState(0);
  const [selectedMentionIndex, setSelectedMentionIndex] = useState(0);
  
  const inputRef = useRef<HTMLInputElement>(null);
  const emojiContainerRef = useRef<HTMLDivElement>(null);
  const textEmojiContainerRef = useRef<HTMLDivElement>(null);
  const personaSwitchRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const mentionPanelRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const sendButtonRef = useRef<HTMLButtonElement>(null);
  const { keyboardHeight, isKeyboardOpen } = useKeyboardHeight();

  // 点击外部关闭标准表情选择器及自定义表情选择器
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (emojiContainerRef.current && !emojiContainerRef.current.contains(e.target as Node)) {
        setShowEmojiPicker(false);
      }
      if (textEmojiContainerRef.current && !textEmojiContainerRef.current.contains(e.target as Node)) {
        setShowTextEmojiPicker(false);
      }
      if (personaSwitchRef.current && !personaSwitchRef.current.contains(e.target as Node)) {
        setShowPersonaSwitch(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // 点击/滑动引用回复时，自动在输入框开头填入 @被回复者（防重复叠加，用户可自由修改或删除）
  useEffect(() => {
    if (!pendingReplyMention || !pendingReplyMention.name) return;
    if (lastReplyMentionTokenRef.current === pendingReplyMention.token) return;
    lastReplyMentionTokenRef.current = pendingReplyMention.token;

    setInputValue((prev) => {
      const next = prependMentionWithoutDuplicate(prev, pendingReplyMention.name);
      return next.value;
    });

    const timer = window.setTimeout(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      const end = el.value.length;
      try {
        el.setSelectionRange(end, end);
      } catch {
        // ignore selection errors on unsupported inputs
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [pendingReplyMention]);

  const hasContent = inputValue.trim().length > 0;
  
  // 计算最终 placeholder（有建议时显示建议）
  const finalPlaceholder = aiSuggestion 
    ? `✨ ${aiSuggestion} ✨` 
    : placeholder || t('chat.inputPlaceholder');

  // 使用 AI 建议（填入输入框）
  const handleUseSuggestion = () => {
    if (aiSuggestion) {
      setInputValue(aiSuggestion);
      if (onUseSuggestion) onUseSuggestion();
      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    }
  };

  // 不采用建议（清除）
  const handleDismissSuggestion = () => {
    if (onUseSuggestion) onUseSuggestion();
  };

  // 生成 AI 建议
  const handleGetSuggest = () => {
    if (onGetSuggest && !disabled) {
      onGetSuggest();
    }
  };

  // 加载用户背包物品
  const loadUserItems = async () => {
    setLoadingItems(true);
    try {
      const items = await shopApi.getMyItems();
      setUserItems(items);
    } catch (err) {
      console.error('加载背包物品失败:', err);
      setUserItems([]);
    } finally {
      setLoadingItems(false);
    }
  };

  // 点击外部关闭更多菜单
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setShowMoreMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // 获取可提及的真实房间成员 + 群内 AI 共演角色
  const fetchMentionableMembers = async (search: string) => {
    if (!roomId) return;
    const kw = search.toLowerCase();

    const aiMentions: MentionableMember[] = roomAiMembers
      .filter((item) => item.aiPersona.name.toLowerCase().includes(kw))
      .map((item) => {
        const formatted = formatPersonaNameWithNumber({
          name: item.aiPersona.name,
          category: 'ai',
          aiOrigin: item.aiPersona.aiOrigin,
          isAi: true,
          instanceNumber: item.aiPersona.instanceNumber,
        });
        return {
          _id: item.aiPersona._id,
          displayName: item.aiPersona.name,
          insertText: formatted,
          avatar: item.aiPersona.avatar,
          title: `AI 共演 · ${item.aiPersona.personality || '读取上下文接戏'}`,
          isAi: true,
          category: 'ai',
          aiOrigin: item.aiPersona.aiOrigin,
          instanceNumber: item.aiPersona.instanceNumber ?? null,
        };
      });

    if (/^[0-9a-f-]{36}$/i.test(roomId)) {
      try {
        const { data } = await supabase
          .from('room_members')
          .select(
            'role, personas:persona_id(id, name, display_name, avatar_url, title, category, role_mode, ai_origin, instance_number, same_name_number)'
          )
          .eq('room_id', roomId)
          .eq('status', 'active')
          .limit(30);

        const members: MentionableMember[] = (data || [])
          .filter((row: any) => row.personas)
          .map((row: any) => {
            const p = row.personas;
            const rawName = String(p.display_name || p.name);
            return {
              _id: String(p.id),
              displayName: rawName,
              insertText: formatPersonaNameWithNumber({
                name: p.name,
                displayName: p.display_name,
                category: p.category,
                roleMode: p.role_mode,
                aiOrigin: p.ai_origin,
                instanceNumber: p.instance_number,
                sameNameNumber: p.same_name_number,
              }),
              avatar: p.avatar_url || undefined,
              title: p.title || undefined,
              role: row.role,
              category: p.category || undefined,
              roleMode: p.role_mode || undefined,
              aiOrigin: p.ai_origin || null,
              instanceNumber: p.instance_number != null ? Number(p.instance_number) : null,
              sameNameNumber: p.same_name_number != null ? Number(p.same_name_number) : null,
            };
          })
          .filter((m) => (m.insertText || m.displayName).toLowerCase().includes(kw));

        setMentionList([...aiMentions, ...members]);
        setSelectedMentionIndex(0);
        return;
      } catch (err) {
        console.warn('获取房间可提及成员失败:', err);
      }
    }

    const fallback: MentionableMember[] = roomPersonas
      .filter((p) => formatPersonaNameWithNumber(p).toLowerCase().includes(kw) || (p.displayName || p.name).toLowerCase().includes(kw))
      .map((p) => ({
        _id: p._id,
        displayName: p.displayName || p.name,
        insertText: formatPersonaNameWithNumber(p),
        avatar: p.avatar,
        title: p.title,
        category: p.category,
        roleMode: p.roleMode,
        aiOrigin: p.aiOrigin ?? null,
        instanceNumber: p.instanceNumber ?? null,
        sameNameNumber: p.sameNameNumber ?? null,
      }));
    setMentionList([...aiMentions, ...fallback]);
    setSelectedMentionIndex(0);
  };

  // 检测 @ 符号
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    const cursorPos = e.target.selectionStart || 0;
    setInputValue(value);
    setCursorPosition(cursorPos);
    
    const textBeforeCursor = value.slice(0, cursorPos);
    const atMatch = textBeforeCursor.match(/@([^\s@]*)$/);
    
    if (atMatch) {
      const searchTerm = atMatch[1];
      setShowMentionPanel(true);
      fetchMentionableMembers(searchTerm);
    } else {
      setShowMentionPanel(false);
    }
  };

  // 插入提及
  const insertMention = (member: MentionableMember) => {
    const textBeforeCursor = inputValue.slice(0, cursorPosition);
    const textAfterCursor = inputValue.slice(cursorPosition);
    const lastAtIndex = textBeforeCursor.lastIndexOf('@');
    const targetMentionText = member.insertText || member.displayName;
    const newText = textBeforeCursor.slice(0, lastAtIndex) + 
      `@${targetMentionText} ` + textAfterCursor;
    
    setInputValue(newText);
    setShowMentionPanel(false);
    setTimeout(() => {
      inputRef.current?.focus();
    }, 50);
  };

  // 键盘事件
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (showMentionPanel && mentionList.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedMentionIndex(prev => (prev + 1) % mentionList.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedMentionIndex(prev => (prev - 1 + mentionList.length) % mentionList.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertMention(mentionList[selectedMentionIndex]);
        return;
      }
      if (e.key === 'Escape') {
        setShowMentionPanel(false);
        return;
      }
    }
    
    if (e.key === 'Enter' && !e.shiftKey && !showMentionPanel && !showMoreMenu) {
      e.preventDefault();
      if (hasContent) {
        handleSend();
      }
    }
  };

  // 点击外部关闭提及面板
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (mentionPanelRef.current && !mentionPanelRef.current.contains(e.target as Node)) {
        setShowMentionPanel(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // 简繁转换
  const handleTranslate = async () => {
    if (!inputValue.trim() || isTranslating) return;
    setIsTranslating(true);
    try {
      const simplified = await traditionalToSimplified(inputValue);
      if (simplified === inputValue) {
        const traditional = await simplifiedToTraditional(inputValue);
        setInputValue(traditional);
      } else {
        setInputValue(simplified);
      }
    } catch (error) {
      console.error('简繁转换失败:', error);
    } finally {
      setIsTranslating(false);
    }
    setShowMoreMenu(false);
  };

  // 发送文本消息
  const handleSend = () => {
    if (!inputValue.trim() || disabled) return;
    
    const isAction = inputValue.startsWith('/me ');
    const content = isAction ? inputValue.slice(4) : inputValue;
    
    setSendAnimation(true);
    setTimeout(() => setSendAnimation(false), 400);
    
    onSendMessage(content, isAction, selectedPersona?._id, false, undefined, speakerMode);
    setInputValue('');
    
    setTimeout(() => {
      inputRef.current?.focus();
    }, 50);
  };

  // ========== 长按录音功能 ==========
  const startRecording = async () => {
    if (!onSendAudio) return;
    if (!selectedPersona) {
      toast.error('请选择发言角色');
      return;
    }
    
    const perm = await ensurePermission('microphone', {
      showGuideOnDenied: true,
    });
    if (!perm.granted) {
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];
      
      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };
      
      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const duration = recordingDuration;
        
        if (recordingTimerRef.current) {
          clearInterval(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }
        
        stream.getTracks().forEach(track => track.stop());
        
        if (duration >= 1 && onSendAudio) {
          await onSendAudio(audioBlob, duration);
        } else if (duration < 1) {
          toast.error('录音时间太短');
        }
        
        setIsRecording(false);
        setRecordingDuration(0);
      };
      
      mediaRecorder.start(100);
      setIsRecording(true);
      setRecordingDuration(0);
      
      recordingTimerRef.current = setInterval(() => {
        setRecordingDuration(prev => {
          if (prev >= 60) {
            if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
              mediaRecorderRef.current.stop();
            }
            return 60;
          }
          return prev + 1;
        });
      }, 1000);
      
    } catch (error) {
      console.error('无法获取麦克风权限:', error);
      toast.error('无法获取麦克风权限');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleSendButtonMouseDown = (e: React.MouseEvent) => {
    if (hasContent) return;
    e.preventDefault();
    startRecording();
  };

  const handleSendButtonMouseUp = () => {
    if (hasContent) return;
    if (isRecording) stopRecording();
  };

  const handleSendButtonMouseLeave = () => {
    if (hasContent) return;
    if (isRecording) stopRecording();
  };

  const handleSendButtonTouchStart = (e: React.TouchEvent) => {
    if (hasContent) return;
    e.preventDefault();
    startRecording();
  };

  const handleSendButtonTouchEnd = () => {
    if (hasContent) return;
    if (isRecording) stopRecording();
  };

  // 🎨 发送表情消息
  const handleSelectEmoji = (emojiUrl: string, emojiId: string) => {
    if (!selectedPersona) {
      toast.error('请选择发言角色');
      return;
    }
    
    setSendAnimation(true);
    setTimeout(() => setSendAnimation(false), 400);
    
    onSendMessage(emojiUrl, false, selectedPersona._id, true, emojiId, speakerMode);
    setShowEmojiPicker(false);
    
    setTimeout(() => {
      inputRef.current?.focus();
    }, 50);
  };

  // 选择标准 Unicode 表情并追加到输入框光标位置 (使用 emoji-picker-react)
  const handleSelectTextEmoji = (emojiData: any) => {
    const emoji = emojiData.emoji;
    const start = inputRef.current?.selectionStart ?? inputValue.length;
    const end = inputRef.current?.selectionEnd ?? inputValue.length;
    const nextValue = inputValue.slice(0, start) + emoji + inputValue.slice(end);
    setInputValue(nextValue);
    
    setShowTextEmojiPicker(false);
    
    setTimeout(() => {
      if (inputRef.current) {
        inputRef.current.focus();
        const nextPos = start + emoji.length;
        inputRef.current.setSelectionRange(nextPos, nextPos);
      }
    }, 50);
  };

  const handleSwitchPersona = (persona: Persona) => {
    onSwitchPersona?.(persona);
    setShowPersonaSwitch(false);
  };

  // 打开礼物弹窗
  const handleOpenGift = () => {
    setShowMoreMenu(false);
    loadUserItems();
    setShowGiftModal(true);
  };

  // 打开发红包弹窗
  const handleOpenRedPacket = () => {
    setShowMoreMenu(false);
    setShowRedPacketModal(true);
  };

  // 打开音乐搜索
  const handleOpenMusic = () => {
    setShowMoreMenu(false);
    onOpenMusicSearch?.();
  };

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // 更多菜单项（图片、音乐、礼物、红包）
  const handlePickImage = () => {
    setShowMoreMenu(false);
    imageFileInputRef.current?.click();
  };

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onSendImage) return;
    if (!file.type.startsWith('image/')) {
      toast.error('请选择图片文件');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      toast.error('图片大小不能超过 15MB');
      return;
    }
    setIsUploadingImage(true);
    try {
      await onSendImage(file);
    } finally {
      setIsUploadingImage(false);
    }
  };

  const moreMenuItems: Array<{
    icon: React.ReactNode;
    label: string;
    onClick: () => void;
    color: string;
    disabled?: boolean;
  }> = [
    ...(onSendImage
      ? [
          {
            icon: isUploadingImage ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ImageIcon className="w-4 h-4" />
            ),
            label: isUploadingImage ? '上传中...' : '发送图片',
            onClick: handlePickImage,
            color: 'from-indigo-500 to-blue-500',
            disabled: isUploadingImage,
          },
        ]
      : []),
    { icon: <Music2 className="w-4 h-4" />, label: '分享音乐 / 链接', onClick: handleOpenMusic, color: 'from-pink-500 to-rose-500' },
    { icon: <Gift className="w-4 h-4" />, label: t('chat.sendGift'), onClick: handleOpenGift, color: 'from-orange-500 to-red-500' },
    { icon: <Coins className="w-4 h-4" />, label: t('chat.sendRedPacket'), onClick: handleOpenRedPacket, color: 'from-red-500 to-amber-500' },
  ];

  // 角色切换按钮（头像）
  const renderPersonaButton = () => {
    const frameName = getFrameNameFromUrl(selectedPersona?.avatarFrame || selectedPersona?.equipped?.avatarFrame);
    
    return (
      <div className="relative flex-shrink-0 tour-persona-btn" ref={personaSwitchRef}>
        <motion.button
          type="button"
          onClick={() => {
            if (!showPersonaSwitch && onLoadRoomPersonas) {
              onLoadRoomPersonas();
            }
            setShowPersonaSwitch(!showPersonaSwitch);
          }}
          whileTap={{ scale: 0.95 }}
          className="focus:outline-none"
          title={selectedPersona ? `发言角色：${formatPersonaNameWithNumber(selectedPersona)}` : '切换或申请入群角色'}
        >
          <AvatarFrame
            avatarUrl={selectedPersona?.avatar || ''}
            frameName={frameName}
            size="sm"
          />
        </motion.button>

        <AnimatePresence>
          {showPersonaSwitch && (
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.95 }}
              className="absolute bottom-full left-0 mb-2 w-60 bg-white dark:bg-slate-800 rounded-xl shadow-xl border border-slate-200/80 dark:border-slate-700 py-1 z-50 overflow-hidden"
            >
              <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 flex items-center justify-between">
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">切换群内发言角色</p>
                <span className="text-[11px] text-slate-400 dark:text-slate-500">已入群 {roomPersonas.length}</span>
              </div>
              <div className="max-h-60 overflow-y-auto">
                {roomPersonas.length === 0 ? (
                  <div className="px-3 py-4 text-center space-y-1">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-300">暂无已入群角色</p>
                    <p className="text-[11px] text-slate-400 dark:text-slate-500">需先申请角色加入本群后才可发言</p>
                  </div>
                ) : (
                  roomPersonas.map((persona, idx) => {
                    const isActive = selectedPersona?._id === persona._id;
                    const pFrameName = getFrameNameFromUrl(persona.avatarFrame || persona.equipped?.avatarFrame);
                    return (
                      <button
                        key={persona._id ? `${persona._id}-${idx}` : `p-${idx}`}
                        type="button"
                        onClick={() => handleSwitchPersona(persona)}
                        className={`w-full px-3 py-2.5 flex items-center gap-3 text-left transition ${isActive ? 'bg-sky-50 dark:bg-sky-900/30' : 'hover:bg-slate-50 dark:hover:bg-slate-700/70'}`}
                      >
                        <AvatarFrame avatarUrl={persona.avatar || ''} frameName={pFrameName} size="sm" />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">{persona.displayName || persona.name}</p>
                          <div className="mt-0.5">
                            <RoleIdentityBadges
                              category={persona.category}
                              roleMode={persona.roleMode}
                              aiOrigin={persona.aiOrigin}
                              instanceNumber={persona.instanceNumber}
                              sameNameNumber={persona.sameNameNumber}
                            />
                          </div>
                        </div>
                        {isActive && <svg className="w-4 h-4 text-sky-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>}
                      </button>
                    );
                  })
                )}
              </div>
              {roomId && onApplyNewPersona && (
                <div className="p-2 border-t border-slate-100 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40">
                  <button
                    type="button"
                    onClick={() => {
                      setShowPersonaSwitch(false);
                      onApplyNewPersona();
                    }}
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg text-xs font-semibold text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40 transition flex items-center justify-center gap-1.5"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>申请新角色入群</span>
                  </button>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  return (
    <>
      <motion.div 
        ref={containerRef}
        className={`
          bg-white dark:bg-gray-900 border-t border-gray-100 dark:border-gray-800 
          flex-shrink-0 transition-all duration-300 tour-chat-input-container
          ${isFocused ? 'shadow-lg' : 'shadow-sm'}
        `}
        animate={{
          paddingBottom: isKeyboardOpen
            ? Math.max(keyboardHeight - 40, 0)
            : isMobile
            ? 10
            : 8,
        }}
        transition={{ duration: 0.25, ease: 'easeOut' }}
        style={{
          paddingTop: isMobile ? 10 : 8,
          paddingLeft: isMobile ? 12 : 16,
          paddingRight: isMobile ? 12 : 16,
        }}
      >
        {/* 发言模式切换栏（角色说 / 本人说）与群内 @AI 快捷召唤 */}
        {(onSpeakerModeChange || roomAiMembers.length > 0 || aiThinkingNames.length > 0) && (
          <div className="w-full max-w-full flex items-center justify-between gap-2 mb-1.5 px-1 overflow-x-auto scrollbar-none">
            <div className="flex items-center gap-1.5 shrink-0">
              {onSpeakerModeChange && (
                <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70">
                  <button
                    type="button"
                    onClick={() => onSpeakerModeChange('character')}
                    className={`px-2.5 py-0.5 sm:py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition whitespace-nowrap ${
                      speakerMode === 'character'
                        ? 'bg-sky-500 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                    }`}
                    title={t('chat.speakAsPersonaTitle')}
                  >
                    <Drama className="w-3 h-3" />
                    <span>{t('chat.speakAsPersona')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSpeakerModeChange('self')}
                    className={`px-2.5 py-0.5 sm:py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition whitespace-nowrap ${
                      speakerMode === 'self'
                        ? 'bg-amber-500 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                    }`}
                    title={t('chat.speakAsUserTitle')}
                  >
                    <User className="w-3 h-3" />
                    <span>{t('chat.speakAsUser')}</span>
                  </button>
                </div>
              )}

              {roomAiMembers.map((ai) => {
                const aiLabel = formatPersonaNameWithNumber({
                  name: ai.aiPersona.name,
                  category: 'ai',
                  aiOrigin: ai.aiPersona.aiOrigin,
                  isAi: true,
                  instanceNumber: ai.aiPersona.instanceNumber,
                });
                return (
                  <button
                    key={ai._id}
                    type="button"
                    onClick={() => {
                      const mentionText = `@${aiLabel} `;
                      setInputValue(
                        inputValue.includes(mentionText.trim())
                          ? inputValue
                          : inputValue
                          ? `${inputValue} ${mentionText}`
                          : mentionText
                      );
                      inputRef.current?.focus();
                    }}
                    className="px-2 py-1 rounded-lg text-[11px] font-medium bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-800/60 hover:bg-sky-100 dark:hover:bg-sky-900/50 transition flex items-center gap-1 whitespace-nowrap shrink-0"
                    title={`@${aiLabel}`}
                  >
                    <Bot className="w-3 h-3" />
                    <span>@{aiLabel}</span>
                  </button>
                );
              })}
            </div>

            {aiThinkingNames.length > 0 && (
              <span className="text-[11px] text-sky-600 dark:text-sky-400 font-medium whitespace-nowrap shrink-0">
                {t('chat.aiThinking', { names: aiThinkingNames.join('、') })}
              </span>
            )}
          </div>
        )}

        {/* 动作扮演提示 */}
        <AnimatePresence>
          {inputValue.startsWith('/me ') && (
            <motion.div
              initial={{ opacity: 0, y: -10, height: 0 }}
              animate={{ opacity: 1, y: 0, height: 'auto' }}
              exit={{ opacity: 0, y: -10, height: 0 }}
              className="flex items-center gap-2 mb-2 px-1 overflow-hidden"
            >
              <span className="text-[10px] bg-purple-100 dark:bg-purple-900/50 text-purple-600 dark:text-purple-300 px-2 py-0.5 rounded-full font-medium">
                {t('chat.actionMode')}
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="flex items-center gap-1.5 sm:gap-2 relative">
          {/* 1. 角色切换按钮（头像） */}
          {renderPersonaButton()}

          {/* 📱 手机端模式下的“+”拓展功能面板按键（包含 AI建议、简繁转换、贴纸、发红包、送礼物、分享音乐） */}
          <div className="relative flex-shrink-0" ref={moreMenuRef}>
            <motion.button
              type="button"
              onClick={() => setShowMoreMenu(!showMoreMenu)}
              whileTap={{ scale: 0.9 }}
              className={`min-w-[40px] min-h-[40px] w-10 h-10 sm:w-9 sm:h-9 rounded-full flex items-center justify-center transition tour-mobile-more-btn ${showMoreMenu ? 'text-blue-500 bg-blue-50 dark:bg-blue-900/30 ring-2 ring-blue-400/30' : 'text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-gray-800'}`}
              title="更多功能菜单"
            >
              {showMoreMenu ? <X className="w-5 h-5" /> : <Plus className="w-5 h-5" />}
            </motion.button>

            <AnimatePresence>
              {showMoreMenu && (
                <motion.div
                  initial={{ opacity: 0, y: 10, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 10, scale: 0.95 }}
                  className={`${isMobile ? 'fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] max-h-[60dvh] overflow-y-auto bg-white/95 dark:bg-gray-800/95 backdrop-blur-xl border border-gray-200/80 dark:border-gray-700/80 shadow-2xl rounded-2xl p-3 z-[999]' : 'absolute bottom-full left-0 mb-2 w-48 bg-white dark:bg-gray-800 rounded-xl shadow-xl border border-gray-100 dark:border-gray-700 py-2 z-50 overflow-hidden'}`}
                >
                  {isMobile ? (
                    <div>
                      <div className="text-xs font-semibold text-gray-400 dark:text-gray-500 mb-2.5 px-1 flex items-center justify-between">
                        <span>✨ {t('chat.moreTools')}</span>
                        <button onClick={() => setShowMoreMenu(false)} className="text-gray-400 hover:text-gray-600"><X className="w-4 h-4" /></button>
                      </div>
                      <div className="grid grid-cols-4 sm:grid-cols-4 gap-2">
                        <button
                          onClick={() => { 
                            setShowMoreMenu(false); 
                            if (inputValue.startsWith('/me ')) {
                              setInputValue(inputValue.replace('/me ', ''));
                            } else {
                              setInputValue('/me ' + inputValue);
                            }
                            inputRef.current?.focus();
                          }}
                          className="flex flex-col items-center justify-center gap-1 p-2 rounded-xl bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-400 hover:bg-purple-100 transition border border-purple-200/50 dark:border-purple-700/30"
                        >
                          <span className="text-lg">🎭</span>
                          <span className="text-[11px] font-medium">{t('chat.actionRoleplay')}</span>
                        </button>
                        <button
                          onClick={() => { setShowMoreMenu(false); handleGetSuggest(); }}
                          className="flex flex-col items-center justify-center gap-1 p-2 rounded-xl bg-yellow-50 dark:bg-yellow-900/20 text-yellow-700 dark:text-yellow-400 hover:bg-yellow-100 transition border border-yellow-200/50 dark:border-yellow-700/30"
                        >
                          <Sparkles className="w-5 h-5 text-amber-500" />
                          <span className="text-[11px] font-medium">{t('chat.aiSuggest')}</span>
                        </button>
                        <button
                          onClick={() => { setShowMoreMenu(false); setShowEmojiPicker(!showEmojiPicker); }}
                          className="flex flex-col items-center justify-center gap-1 p-2 rounded-xl bg-indigo-50 dark:bg-indigo-900/20 text-indigo-700 dark:text-indigo-400 hover:bg-indigo-100 transition border border-indigo-200/50 dark:border-indigo-700/30"
                        >
                          <Smile className="w-5 h-5 text-indigo-500" />
                          <span className="text-[11px] font-medium">{t('chat.stickers')}</span>
                        </button>
                        <button
                          onClick={() => { setShowMoreMenu(false); handleTranslate(); }}
                          disabled={!hasContent || isTranslating}
                          className={`flex flex-col items-center justify-center gap-1 p-2 rounded-xl bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-400 hover:bg-green-100 transition border border-green-200/50 dark:border-green-700/30 ${!hasContent ? 'opacity-50 cursor-not-allowed' : ''}`}
                        >
                          <Languages className="w-5 h-5 text-emerald-500" />
                          <span className="text-[11px] font-medium">{t('chat.convertScript')}</span>
                        </button>
                        <button
                          onClick={() => { setShowMoreMenu(false); setShowGiftModal(true); }}
                          className="flex flex-col items-center justify-center gap-1 p-2 rounded-xl bg-pink-50 dark:bg-pink-900/20 text-pink-700 dark:text-pink-400 hover:bg-pink-100 transition border border-pink-200/50 dark:border-pink-700/30"
                        >
                          <Gift className="w-5 h-5 text-pink-500" />
                          <span className="text-[11px] font-medium">{t('chat.sendGift')}</span>
                        </button>
                        <button
                          onClick={() => { setShowMoreMenu(false); setShowRedPacketModal(true); }}
                          className="flex flex-col items-center justify-center gap-1 p-2 rounded-xl bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 hover:bg-red-100 transition border border-red-200/50 dark:border-red-700/30"
                        >
                          <Coins className="w-5 h-5 text-red-500" />
                          <span className="text-[11px] font-medium">{t('chat.sendRedPacket')}</span>
                        </button>
                        <button
                          onClick={() => { setShowMoreMenu(false); onOpenMusicSearch?.(); }}
                          className="flex flex-col items-center justify-center gap-1 p-2 rounded-xl bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-400 hover:bg-blue-100 transition border border-blue-200/50 dark:border-blue-700/30"
                        >
                          <Music2 className="w-5 h-5 text-blue-500" />
                          <span className="text-[11px] font-medium whitespace-nowrap">音乐 / 链接</span>
                        </button>
                        {onSendImage && (
                          <button
                            onClick={handlePickImage}
                            disabled={isUploadingImage}
                            className="flex flex-col items-center justify-center gap-1 p-2 rounded-xl bg-indigo-50 dark:bg-indigo-900/20 text-indigo-700 dark:text-indigo-400 hover:bg-indigo-100 transition border border-indigo-200/50 dark:border-indigo-700/30 disabled:opacity-50"
                          >
                            {isUploadingImage ? (
                              <Loader2 className="w-5 h-5 text-indigo-500 animate-spin" />
                            ) : (
                              <ImageIcon className="w-5 h-5 text-indigo-500" />
                            )}
                            <span className="text-[11px] font-medium whitespace-nowrap">
                              {isUploadingImage ? '上传中' : '发送图片'}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    moreMenuItems.map((item, idx) => (
                      <button
                        key={idx}
                        onClick={item.onClick}
                        disabled={item.disabled}
                        className={`w-full px-4 py-2.5 flex items-center gap-3 transition text-left ${item.disabled ? 'opacity-40 cursor-not-allowed' : 'hover:bg-gray-50 dark:hover:bg-gray-700'}`}
                      >
                        <div className={`w-7 h-7 rounded-lg bg-gradient-to-r ${item.color} flex items-center justify-center text-white`}>
                          {item.icon}
                        </div>
                        <span className="text-sm text-gray-700 dark:text-gray-300">{item.label}</span>
                      </button>
                    ))
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* 💻 电脑端模式特有的快捷按钮（手机端收纳至“+”工具盘） */}
          {!isMobile && (
            <>
              {/* 3. AI 建议按钮（💡） */}
              <motion.button
                type="button"
                onClick={handleGetSuggest}
                whileTap={{ scale: 0.9 }}
                className={`flex-shrink-0 w-9 h-9 rounded-full flex items-center justify-center transition tour-ai-suggest-btn ${
                  aiSuggestion 
                    ? 'text-yellow-500 bg-yellow-50 dark:bg-yellow-900/30' 
                    : 'text-gray-400 hover:text-yellow-500 hover:bg-yellow-50 dark:hover:bg-yellow-900/30'
                }`}
                title={t('chat.aiSuggest')}
              >
                <Sparkles className="w-5 h-5" />
              </motion.button>

              {/* 4. 标准 Unicode 表情按钮（😊） */}
              <div className="relative flex-shrink-0" ref={textEmojiContainerRef}>
                <motion.button
                  type="button"
                  onClick={() => setShowTextEmojiPicker(!showTextEmojiPicker)}
                  whileTap={{ scale: 0.9 }}
                  className={`w-9 h-9 rounded-full flex items-center justify-center transition tour-emoji-standard-btn ${showTextEmojiPicker ? 'text-blue-500 bg-blue-50 dark:bg-blue-900/30' : 'text-gray-400 hover:text-yellow-500 hover:bg-gray-100 dark:hover:bg-gray-800'}`}
                  title={t('chat.stickers')}
                >
                  <Smile className="w-5 h-5" />
                </motion.button>

                <AnimatePresence>
                  {showTextEmojiPicker && (
                    <motion.div 
                      initial={{ opacity: 0, y: 20, scale: 0.95 }} 
                      animate={{ opacity: 1, y: 0, scale: 1 }} 
                      exit={{ opacity: 0, y: 20, scale: 0.95 }} 
                      className="absolute bottom-full right-0 mb-2 z-50 shadow-2xl rounded-2xl overflow-hidden"
                    >
                      <EmojiPickerReact 
                        onEmojiClick={handleSelectTextEmoji}
                        theme={document.documentElement.classList.contains('dark') ? 'dark' as any : 'light' as any}
                      />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* 4.5. 角色专属贴纸包按钮 */}
              <div className="relative flex-shrink-0 tour-emoji-custom-btn" ref={emojiContainerRef}>
                <motion.button
                  type="button"
                  onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                  whileTap={{ scale: 0.9 }}
                  className={`w-9 h-9 rounded-full flex items-center justify-center transition ${showEmojiPicker ? 'text-blue-500 bg-blue-50 dark:bg-blue-900/30' : 'text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-gray-800'}`}
                  title={t('chat.stickers')}
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </motion.button>

                <AnimatePresence>
                  {showEmojiPicker && (
                    <motion.div initial={{ opacity: 0, y: 20, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 20, scale: 0.95 }} className="absolute bottom-full left-0 mb-2 z-50">
                      <EmojiPicker onSelect={handleSelectEmoji} onClose={() => setShowEmojiPicker(false)} />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* 4.6. 简繁转换 */}
              <motion.button
                type="button"
                onClick={handleTranslate}
                disabled={!hasContent || isTranslating}
                whileTap={{ scale: 0.9 }}
                className={`flex-shrink-0 w-9 h-9 rounded-full flex items-center justify-center transition ${
                  isTranslating 
                    ? 'opacity-40 cursor-not-allowed text-green-500 bg-green-50 dark:bg-green-900/30' 
                    : !hasContent 
                      ? 'text-gray-300 dark:text-gray-600 cursor-not-allowed'
                      : 'text-gray-400 hover:text-green-500 hover:bg-green-50 dark:hover:bg-green-900/30'
                }`}
                title={t('chat.convertScript')}
              >
                {isTranslating ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <Languages className="w-5 h-5" />
                )}
              </motion.button>
            </>
          )}

          {/* 5. 核心消息输入框（宽阔自适应） */}
          <div className="flex-1 min-w-0 relative">
            <div className="relative flex items-center">
              <input 
                ref={inputRef}
                type="text" 
                value={inputValue}
                onChange={handleInputChange}
                onKeyDown={handleKeyDown}
                onFocus={() => {
                  setIsFocused(true);
                  setTimeout(() => {
                    inputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
                  }, 150);
                }}
                onBlur={() => setIsFocused(false)}
                placeholder={finalPlaceholder}
                className={`w-full rounded-2xl ${isMobile ? 'min-h-[42px] pl-3.5 pr-10 py-2 text-base sm:text-sm' : 'min-h-[38px] px-4 py-2 text-sm'} transition-all duration-300 outline-none bg-gray-100 dark:bg-gray-800 ${isFocused ? 'bg-white dark:bg-gray-700 ring-2 ring-blue-500/50 shadow-md' : 'hover:bg-gray-50 dark:hover:bg-gray-700'} ${disabled ? 'opacity-50 cursor-not-allowed' : ''} ${aiSuggestion ? 'border-2 border-yellow-400/50' : ''}`}
                disabled={disabled}
                maxLength={2000}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                enterKeyHint="send"
              />

              {/* 手机端输入框内部自带的快速 Emoji 按钮 */}
              {isMobile && (
                <button
                  type="button"
                  onClick={() => setShowTextEmojiPicker(!showTextEmojiPicker)}
                  className="absolute right-2.5 text-gray-400 hover:text-yellow-500 transition p-1"
                  title="选择表情"
                >
                  <Smile className="w-4 h-4" />
                </button>
              )}
              
              {/* AI 建议按钮组（有建议时显示） */}
              {aiSuggestion && (
                <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                  {/* 使用建议按钮 */}
                  <button
                    onClick={handleUseSuggestion}
                    className="text-[10px] bg-yellow-100 dark:bg-yellow-900/50 text-yellow-700 dark:text-yellow-300 px-2 py-1 rounded-full hover:bg-yellow-200 transition flex items-center gap-1"
                    title="使用此建议"
                  >
                    <Sparkles className="w-3 h-3" />
                    使用
                  </button>
                  {/* 不采用建议按钮 */}
                  <button
                    onClick={handleDismissSuggestion}
                    className="text-[10px] bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400 px-2 py-1 rounded-full hover:bg-gray-200 dark:hover:bg-gray-600 transition flex items-center gap-1"
                    title="不采用"
                  >
                    <X className="w-3 h-3" />
                    忽略
                  </button>
                </div>
              )}
            </div>

            {/* 手机端下的 Emoji 弹出框 */}
            {isMobile && showTextEmojiPicker && (
              <div className="fixed inset-x-2 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] max-w-[calc(100vw-1rem)] max-h-[min(380px,calc(100dvh-5.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)))] flex flex-col z-[9999] shadow-2xl rounded-2xl overflow-hidden bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800">
                <div className="shrink-0 px-3 py-2 border-b border-gray-100 dark:border-gray-800 flex justify-between items-center text-xs font-semibold text-gray-500">
                  <span>表情符号</span>
                  <button
                    type="button"
                    aria-label="关闭表情面板"
                    onClick={() => setShowTextEmojiPicker(false)}
                    className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex-1 min-h-0 overflow-hidden">
                  <EmojiPickerReact
                    onEmojiClick={handleSelectTextEmoji}
                    width="100%"
                    height={
                      typeof window !== 'undefined'
                        ? Math.min(320, Math.max(180, window.innerHeight - 170))
                        : 300
                    }
                    theme={document.documentElement.classList.contains('dark') ? 'dark' as any : 'light' as any}
                  />
                </div>
              </div>
            )}
            
            {/* @ 提及面板 */}
            <AnimatePresence>
              {showMentionPanel && mentionList.length > 0 && (
                <motion.div
                  ref={mentionPanelRef}
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="absolute bottom-full left-0 mb-2 w-64 bg-white dark:bg-gray-800 rounded-xl shadow-lg border border-gray-200 dark:border-gray-700 z-50 overflow-hidden"
                >
                  <div className="px-3 py-2 text-xs text-gray-400 border-b border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
                    提及成员
                  </div>
                  <div className="max-h-48 overflow-y-auto">
                    {mentionList.map((member, index) => (
                      <button
                        key={member._id ? `${member._id}-${index}` : `m-${index}`}
                        type="button"
                        onClick={() => insertMention(member)}
                        onMouseEnter={() => setSelectedMentionIndex(index)}
                        className={`w-full px-3 py-2 text-left flex items-center gap-2.5 transition ${index === selectedMentionIndex ? 'bg-sky-50 dark:bg-sky-900/30' : 'hover:bg-gray-50 dark:hover:bg-gray-700'}`}
                      >
                        {member.avatar ? (
                          <img
                            src={member.avatar}
                            alt={member.displayName}
                            className="w-7 h-7 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                          />
                        ) : (
                          <div className={`w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0 ${member.isAi ? 'bg-gradient-to-br from-sky-500 to-indigo-600' : 'bg-gradient-to-br from-blue-400 to-cyan-500'}`}>
                            {(member?.displayName || '?').charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-medium text-gray-800 dark:text-gray-200 truncate flex items-center gap-1.5 flex-wrap">
                            <span className="truncate">{member.displayName}</span>
                            <RoleIdentityBadges
                              category={member.isAi ? 'ai' : (member.category as any)}
                              roleMode={member.roleMode as any}
                              aiOrigin={member.aiOrigin as any}
                              instanceNumber={member.instanceNumber ?? undefined}
                              sameNameNumber={member.sameNameNumber ?? undefined}
                            />
                            {member.isAi && (
                              <span className="text-[10px] font-semibold text-sky-600 dark:text-sky-400">
                                AI
                              </span>
                            )}
                          </div>
                          {member.title && (
                            <div className="text-xs text-gray-400 truncate">
                              {member.title}
                            </div>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* 6. 发送/录音按钮 */}
          <motion.button 
            ref={sendButtonRef}
            onClick={hasContent ? handleSend : undefined}
            onMouseDown={!hasContent ? handleSendButtonMouseDown : undefined}
            onMouseUp={!hasContent ? handleSendButtonMouseUp : undefined}
            onMouseLeave={!hasContent ? handleSendButtonMouseLeave : undefined}
            onTouchStart={!hasContent ? handleSendButtonTouchStart : undefined}
            onTouchEnd={!hasContent ? handleSendButtonTouchEnd : undefined}
            disabled={disabled || (!hasContent && !onSendAudio)}
            whileTap={hasContent && !disabled ? { scale: 0.85 } : {}}
            animate={sendAnimation ? { scale: [1, 0.8, 1], rotate: [0, -15, 0] } : {}}
            transition={{ duration: 0.3 }}
            className={`flex-shrink-0 min-w-[40px] min-h-[40px] w-10 h-10 sm:w-9 sm:h-9 rounded-full flex items-center justify-center transition ${
              hasContent 
                ? 'bg-gradient-to-r from-blue-500 to-cyan-500 text-white shadow-md' 
                : isRecording
                  ? 'bg-red-500 text-white animate-pulse'
                  : 'bg-gray-200 dark:bg-gray-700 text-gray-500 dark:text-gray-400'
            }`}
            title={hasContent ? "发送" : (isRecording ? `录音中 ${formatDuration(recordingDuration)}` : "长按录音")}
          >
            {hasContent ? (
              <Send className="w-4 h-4" />
            ) : isRecording ? (
              <span className="text-[10px] font-medium">{formatDuration(recordingDuration)}</span>
            ) : (
              <Mic className="w-4 h-4" />
            )}
          </motion.button>
        </div>
      </motion.div>

      {/* 礼物弹窗 */}
      <GiftModal
        isOpen={showGiftModal}
        onClose={() => {
          setShowGiftModal(false);
          setSelectedItemForGift(null);
        }}
        itemId={selectedItemForGift?.id || ''}
        itemName={selectedItemForGift?.name || ''}
        itemImage={selectedItemForGift?.image || ''}
        itemPrice={selectedItemForGift?.price || 0}
        onSuccess={() => {
          setShowGiftModal(false);
          setSelectedItemForGift(null);
          loadUserItems();
        }}
      />

      {/* 红包弹窗 */}
      {roomId && (
        <RedPacketModal
          isOpen={showRedPacketModal}
          onClose={() => setShowRedPacketModal(false)}
          roomId={roomId}
          onSuccess={() => setShowRedPacketModal(false)}
        />
      )}

      {/* 隐藏的图片上传选择器 */}
      <input
        ref={imageFileInputRef}
        type="file"
        accept="image/*"
        onChange={handleImageFileChange}
        className="hidden"
      />
    </>
  );
};

export default ChatInput;