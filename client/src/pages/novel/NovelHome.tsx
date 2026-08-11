// client/src/pages/novel/NovelHome.tsx

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { novelApi, roomApi, authApi, type Persona, type User } from '../../services/api';
import type { Novel } from '../../types/novel';
import { usePersona } from '../../hooks/usePersona';
import { useNovelTTS } from '../../hooks/useNovelTTS';
import { useAppData } from '../../contexts/AppDataContext';
import AvatarFrame from '../../components/common/AvatarFrame';
import DiamondBalance from '../../components/diamond/DiamondBalance';
import PersonaSwitchPanel from '../../components/common/PersonaSwitchPanel';
import { auth } from '../../firebase/config';
import toast from 'react-hot-toast';
import { setGlobalAFKDisabled } from '../../contexts/AFKContext';
import { ArrowLeft, BookOpen, Search, X, Sparkles, TrendingUp, Clock, Heart, MessageSquare, ThumbsUp, Send, Filter, Plus, BarChart2 } from 'lucide-react';
import { ANTICIPATION_TAG_CATEGORIES, ALL_ANTICIPATION_TAGS } from '../../constants/novelTags';
import '../../styles/novel.css';

const NovelHome: React.FC = () => {
  const navigate = useNavigate();
  
  // ========== 用户状态 ==========
  const { currentPersona, myPersonas, refresh: refreshPersona, isLoggedIn: personaLoggedIn, loading: personaLoading } = usePersona({ 
    enabled: true 
  });
  const [user, setUser] = useState<User | null>(null);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showPersonaSwitch, setShowPersonaSwitch] = useState(false);
  const [favoritesCount, setFavoritesCount] = useState(0);
  const [followsCount, setFollowsCount] = useState(0);
  const [pendingApplicationsCount, setPendingApplicationsCount] = useState(0);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const personaPanelRef = useRef<HTMLDivElement>(null);
  
  // 🔥 从全局获取小说数据（自动轮询）
  const { novels, refreshNovels } = useAppData();
  
  // ========== 本地状态（只保留UI相关） ==========
  const [totalWords, setTotalWords] = useState(0);
  const [loading, setLoading] = useState(true);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('全部');
  const [sortBy, setSortBy] = useState<'latest' | 'popular' | 'likes' | 'wordCount'>('latest');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  
  // ========== 小说详情模态框 ==========
  const [selectedNovel, setSelectedNovel] = useState<Novel | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [chapters, setChapters] = useState<any[]>([]);
  const [isFavorited, setIsFavorited] = useState(false);
  const [isFollowing, setIsFollowing] = useState(false);
  
  // ========== 阅读器 ==========
  const [showReader, setShowReader] = useState(false);
  const [currentChapter, setCurrentChapter] = useState<{ id: string; content: string; title: string; number: number } | null>(null);
  const [fontSize, setFontSize] = useState(18);
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [isReaderAuthorMode, setIsReaderAuthorMode] = useState(false);
  
  // ========== 作者申请 ==========
  const [showApplyModal, setShowApplyModal] = useState(false);
  const [applicationStatus, setApplicationStatus] = useState<'pending' | 'approved' | 'rejected' | null>(null);
  
  // ========== 赞赏 ==========
  const [showDonateModal, setShowDonateModal] = useState(false);
  const [donateAmount, setDonateAmount] = useState(10);
  const [donateMessage, setDonateMessage] = useState('');
  
  // ========== 导航高亮 ==========
  const [activeNav, setActiveNav] = useState('home');

  // ========== 小说评论状态 ==========
  const [detailTab, setDetailTab] = useState<'info' | 'comments'>('info');
  const [comments, setComments] = useState<any[]>([]);
  const [newCommentText, setNewCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [loadingComments, setLoadingComments] = useState(false);

  // ========== 阅读器进度记录 ==========
  const [savedProgress, setSavedProgress] = useState<{ chapterId: string; chapterTitle: string; chapterNumber: number; scrollTop: number } | null>(null);
  const readerBodyRef = useRef<HTMLDivElement>(null);

  // ========== TTS (语音朗读) ==========
  const paragraphs = useMemo(() => {
    return currentChapter ? currentChapter.content.split('\n') : [];
  }, [currentChapter]);

  const tts = useNovelTTS({
    paragraphs,
    chapterTitle: currentChapter?.title,
  });

  // 当阅读器关闭时停止语音
  useEffect(() => {
    if (!showReader) {
      tts.stop();
    }
  }, [showReader]);

  // 当章节切换时停止语音
  useEffect(() => {
    tts.stop();
  }, [currentChapter?.id]);

  const [showTtsPanel, setShowTtsPanel] = useState(false);

  // ========== 读者期待表状态 ==========
  const [anticipations, setAnticipations] = useState<any[]>([]);
  const [loadingAnticipations, setLoadingAnticipations] = useState(false);
  const [showCreateAnticipation, setShowCreateAnticipation] = useState(false);
  const [newAnticipationTitle, setNewAnticipationTitle] = useState('');
  const [newAnticipationDesc, setNewAnticipationDesc] = useState('');
  const [newAnticipationTags, setNewAnticipationTags] = useState<string[]>([]);
  const [submittingAnticipation, setSubmittingAnticipation] = useState(false);
  const [anticipationSearch, setAnticipationSearch] = useState('');
  const [anticipationSelectedTags, setAnticipationSelectedTags] = useState<string[]>([]);
  const [showTagDropdown, setShowTagDropdown] = useState(false);
  const tagDropdownRef = useRef<HTMLDivElement>(null);

  // 🔥 使用 usePersona 返回的登录状态
  const isLoggedIn = personaLoggedIn;

  // 🔥 检查 token 是否存在
  const hasToken = useCallback(() => {
    return !!localStorage.getItem('token');
  }, []);

  // 🆕 等待角色加载完成后再渲染内容
  const [authReady, setAuthReady] = useState(false);

  // ========== 排序选项 ==========
  const sortOptions = useMemo(() => [
    { value: 'latest', label: '最新发布', icon: <Clock size={14} /> },
    { value: 'popular', label: '最多阅读', icon: <TrendingUp size={14} /> },
    { value: 'likes', label: '最多点赞', icon: <Heart size={14} /> },
    { value: 'wordCount', label: '字数最多', icon: <BookOpen size={14} /> },
  ], []);

  // ========== 分类列表 ==========
  const categories = useMemo(() => 
    ['全部', '武侠', '玄幻', '言情', '历史', '悬疑', '科幻', '文学', '其他'],
  []);

  // 🆕 等待 auth 和 persona 加载完成
  useEffect(() => {
    // 如果有 token，等待 persona 加载完成
    if (hasToken()) {
      if (!personaLoading) {
        setAuthReady(true);
      }
    } else {
      // 没有 token，直接准备就绪
      setAuthReady(true);
    }
  }, [hasToken, personaLoading]);

  // ========== 禁用 AFK ==========
  useEffect(() => {
    setGlobalAFKDisabled(true);
    return () => setGlobalAFKDisabled(false);
  }, []);

  // ========== 辅助函数 ==========
  const formatWordCount = useCallback((count: number) => {
    if (count >= 10000) return (count / 10000).toFixed(1) + '万';
    return count.toLocaleString();
  }, []);

  const isRecentUpdate = useCallback((dateStr: string) => {
    const diff = (Date.now() - new Date(dateStr).getTime()) / (1000 * 60 * 60 * 24);
    return diff <= 7;
  }, []);

  const scrollToSection = useCallback((sectionId: string, navName: string) => {
    setActiveNav(navName);
    document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  const getAuthorId = useCallback((novel: Novel): string => {
    if (typeof novel.authorPersonaId === 'string') {
      return novel.authorPersonaId;
    }
    return novel.authorPersonaId?._id || '';
  }, []);

  const getNovelId = useCallback((favorite: any): string => {
    if (typeof favorite.novelId === 'string') {
      return favorite.novelId;
    }
    return favorite.novelId?._id || '';
  }, []);

  const getFollowAuthorId = useCallback((follow: any): string => {
    if (typeof follow.authorPersonaId === 'string') {
      return follow.authorPersonaId;
    }
    return follow.authorPersonaId?._id || '';
  }, []);

  // 🔥 返回按钮处理：已登录回聊天，未登录回登录页
  const handleBack = useCallback(() => {
    if (isLoggedIn) {
      navigate('/chat');
    } else {
      const redirectParam = encodeURIComponent(location.pathname + location.search);
      navigate(`/login?redirect=${redirectParam}`);
    }
  }, [isLoggedIn, navigate, location]);

  // 🔥 检查登录状态
  const checkAuth = useCallback((): boolean => {
    if (!isLoggedIn) {
      toast.error('请先登录后再操作', { icon: '🔒' });
      return false;
    }
    return true;
  }, [isLoggedIn]);

  // ========== 加载用户信息（有 token 才加载） ==========
  useEffect(() => {
    const loadUser = async () => {
      if (!hasToken()) {
        setUser(null);
        return;
      }
      try {
        const userData = await authApi.getCurrentUser();
        setUser(userData);
      } catch (error) {
        console.error('加载用户失败:', error);
        localStorage.removeItem('token');
      }
    };
    loadUser();
  }, [hasToken]);

  // ========== 加载用户统计数据（有 token 才加载） ==========
  const loadUserStats = useCallback(async () => {
    if (!hasToken() || !currentPersona) return;
    try {
      const [favRes, followRes] = await Promise.all([
        novelApi.getMyFavorites(currentPersona._id),
        novelApi.getMyFollows(currentPersona._id)
      ]);
      setFavoritesCount(favRes.favorites.length);
      setFollowsCount(followRes.follows.length);
    } catch (error) {
      console.error('加载统计失败:', error);
    }
  }, [currentPersona, hasToken]);

  const loadPendingCount = useCallback(async () => {
    if (!hasToken()) return;
    if (user?.role !== 'admin' && user?.role !== 'super_admin' && user?.role !== 'owner') return;
    try {
      const res = await novelApi.getPendingApplications();
      setPendingApplicationsCount(res.applications.filter(a => a.status === 'pending').length);
    } catch (error) {
      console.error('加载待审核数量失败:', error);
    }
  }, [user, hasToken]);

  useEffect(() => {
    if (currentPersona) {
      loadUserStats();
    }
    if (user) {
      loadPendingCount();
    }
  }, [currentPersona, user, loadUserStats, loadPendingCount]);

  // ========== 加载小说列表 ==========
  const loadNovels = useCallback(async (reset = true) => {
    if (reset) setLoading(true);
    try {
      const params: any = { limit: 20, page: reset ? 1 : page, sort: sortBy };
      if (searchKeyword) params.search = searchKeyword;
      if (selectedCategory !== '全部') params.category = selectedCategory;
      
      await refreshNovels();
      
      const res = await novelApi.getNovels(params);
      if (reset) {
        const total = res.novels.reduce((sum: number, n: any) => sum + (n.wordCount || 0), 0);
        setTotalWords(total);
        setPage(1);
      } else {
        setTotalWords(prev => prev + res.novels.reduce((sum: number, n: any) => sum + (n.wordCount || 0), 0));
      }
      setHasMore(res.pagination.page < res.pagination.pages);
    } catch (error) {
      console.error('加载小说失败:', error);
    } finally {
      setLoading(false);
    }
  }, [searchKeyword, selectedCategory, sortBy, page, refreshNovels]);

  // 当筛选条件变化时重新加载
  useEffect(() => {
    loadNovels(true);
  }, [searchKeyword, selectedCategory, sortBy, loadNovels]);

  // ========== 滚动加载更多 ==========
  useEffect(() => {
    const handleScroll = () => {
      if (loading || !hasMore) return;
      const scrollTop = document.documentElement.scrollTop;
      const windowHeight = window.innerHeight;
      const docHeight = document.documentElement.scrollHeight;
      if (scrollTop + windowHeight >= docHeight - 300) {
        setPage(p => p + 1);
        loadNovels(false);
      }
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, [loading, hasMore, loadNovels]);

  // 点击外部关闭菜单和角色切换面板
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setShowUserMenu(false);
      }
      if (personaPanelRef.current && !personaPanelRef.current.contains(e.target as Node)) {
        setShowPersonaSwitch(false);
      }
      if (tagDropdownRef.current && !tagDropdownRef.current.contains(e.target as Node)) {
        setShowTagDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // ========== 退出登录 ==========
  const handleLogout = useCallback(async () => {
    try {
      await auth.signOut();
      localStorage.removeItem('token');
      localStorage.removeItem('lastUsedPersonaId');
      window.location.href = '/';
    } catch (error) {
      toast.error('退出失败');
    }
  }, []);

  // ========== 切换角色 ==========
  const switchPersona = useCallback(async (persona: Persona) => {
    try {
      await roomApi.setActivePersona(persona._id);
      localStorage.setItem('lastUsedPersonaId', persona._id);
      await refreshPersona();
      window.dispatchEvent(new CustomEvent('personaChanged', { detail: persona }));
      setShowPersonaSwitch(false);
      toast.success(`已切换至 ${persona.displayName || persona.name}`);
    } catch (error) {
      toast.error('切换角色失败');
    }
  }, [refreshPersona]);

  // ========== 打开小说详情 ==========
  const handleOpenNovel = useCallback(async (novelId: string) => {
    try {
      const res = await novelApi.getNovelDetail(novelId);
      setSelectedNovel(res.novel);
      setChapters(res.chapters);
      setDetailTab('info'); // Reset tab to Info
      setShowModal(true);
      
      // Load saved reading progress
      const saved = localStorage.getItem(`moxiangge_progress_${novelId}`);
      if (saved) {
        try {
          setSavedProgress(JSON.parse(saved));
        } catch (e) {
          setSavedProgress(null);
        }
      } else {
        setSavedProgress(null);
      }

      // Load comments
      setLoadingComments(true);
      try {
        const commentsRes = await novelApi.getComments(novelId);
        setComments(commentsRes.comments);
      } catch (err) {
        console.error('加载评论失败:', err);
      } finally {
        setLoadingComments(false);
      }
      
      if (isLoggedIn && currentPersona) {
        try {
          const favRes = await novelApi.getMyFavorites(currentPersona._id);
          setIsFavorited(favRes.favorites.some(f => getNovelId(f) === novelId));
        } catch (e) {}
        
        try {
          const followRes = await novelApi.getMyFollows(currentPersona._id);
          const authorId = getAuthorId(res.novel);
          setIsFollowing(followRes.follows.some(f => getFollowAuthorId(f) === authorId));
        } catch (e) {}
      }
    } catch (error) {
      console.error('加载小说详情失败:', error);
      toast.error('加载失败');
    }
  }, [currentPersona, getAuthorId, getFollowAuthorId, getNovelId, isLoggedIn]);

  // ========== 收藏/取消收藏（需要登录） ==========
  const handleToggleFavorite = useCallback(async () => {
    if (!checkAuth()) return;
    if (!currentPersona || !selectedNovel) {
      toast.error('请先选择角色');
      return;
    }
    try {
      const res = await novelApi.toggleFavorite(selectedNovel._id, currentPersona._id);
      setIsFavorited(res.action === 'added');
      toast.success(res.message);
      loadUserStats();
    } catch (error) {
      toast.error('操作失败');
    }
  }, [checkAuth, currentPersona, selectedNovel, loadUserStats]);

  // ========== 关注/取消关注作者（需要登录） ==========
  const handleToggleFollow = useCallback(async () => {
    if (!checkAuth()) return;
    if (!currentPersona || !selectedNovel) {
      toast.error('请先选择角色');
      return;
    }
    try {
      const authorId = getAuthorId(selectedNovel);
      const res = await novelApi.toggleFollow(authorId, currentPersona._id);
      setIsFollowing(res.action === 'followed');
      toast.success(res.message);
      loadUserStats();
    } catch (error) {
      toast.error('操作失败');
    }
  }, [checkAuth, currentPersona, selectedNovel, getAuthorId, loadUserStats]);

  // ========== 小说评论发表与点赞 ==========
  const handleAddComment = useCallback(async () => {
    if (!checkAuth()) return;
    if (!selectedNovel) return;
    if (!newCommentText.trim()) {
      toast.error('评论内容不能为空');
      return;
    }
    setSubmittingComment(true);
    try {
      const res = await novelApi.addComment(selectedNovel._id, newCommentText.trim());
      if (res.success) {
        toast.success('发表评论成功！');
        setNewCommentText('');
        // 重新加载评论
        const commentsRes = await novelApi.getComments(selectedNovel._id);
        setComments(commentsRes.comments);
      }
    } catch (error: any) {
      toast.error(error.message || '发表评论失败');
    } finally {
      setSubmittingComment(false);
    }
  }, [checkAuth, selectedNovel, newCommentText]);

  const handleLikeComment = useCallback(async (commentId: string) => {
    if (!checkAuth()) return;
    try {
      const res = await novelApi.likeComment(commentId);
      
      // 本地状态实时修改更新
      setComments(prev => prev.map(c => {
        if (c._id === commentId) {
          // 判断用户是否已赞
          const currentUserId = user?._id || '';
          let updatedLikedBy = [...(c.likedBy || [])];
          if (res.hasLiked) {
            if (!updatedLikedBy.includes(currentUserId)) {
              updatedLikedBy.push(currentUserId);
            }
          } else {
            updatedLikedBy = updatedLikedBy.filter(id => id !== currentUserId);
          }
          return {
            ...c,
            likes: res.likes,
            likedBy: updatedLikedBy
          };
        }
        return c;
      }));
      toast.success(res.hasLiked ? '点赞成功 👍' : '已取消点赞');
    } catch (error: any) {
      toast.error('操作失败');
    }
  }, [checkAuth, user]);

  // ========== 开始阅读（公开，不需要登录） ==========
  const handleStartReading = useCallback(async () => {
    if (!selectedNovel || chapters.length === 0) {
      toast.error('暂无章节');
      return;
    }
    
    const isAuthor = currentPersona && 
      (typeof selectedNovel.authorPersonaId === 'string'
        ? selectedNovel.authorPersonaId === currentPersona._id
        : selectedNovel.authorPersonaId?._id === currentPersona._id);
    
    setIsReaderAuthorMode(isAuthor);
    setShowModal(false);
    await loadChapterContent(chapters[0]._id);
    setShowReader(true);
  }, [selectedNovel, chapters, currentPersona]);

  // ========== 加载章节内容 ==========
  const loadChapterContent = useCallback(async (chapterId: string, restoreScrollTop: number = 0) => {
    if (!selectedNovel) return;
    try {
      const res = await novelApi.getChapter(selectedNovel._id, chapterId);
      setCurrentChapter({
        id: res.chapter._id,
        content: res.chapter.content,
        title: res.chapter.title,
        number: res.chapter.chapterNumber
      });

      // 保存最新阅读进度
      localStorage.setItem(`moxiangge_progress_${selectedNovel._id}`, JSON.stringify({
        chapterId: res.chapter._id,
        chapterTitle: res.chapter.title,
        chapterNumber: res.chapter.chapterNumber,
        scrollTop: restoreScrollTop,
        timestamp: Date.now()
      }));

      // 如果有历史位置，延迟恢复滚动
      if (restoreScrollTop > 0) {
        setTimeout(() => {
          if (readerBodyRef.current) {
            readerBodyRef.current.scrollTop = restoreScrollTop;
          }
        }, 120);
      }
    } catch (error) {
      console.error('加载章节失败:', error);
      toast.error('加载章节失败');
    }
  }, [selectedNovel]);

  // 处理阅读器滚动事件以实时保存进度
  const handleReaderScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const target = e.currentTarget;
    if (!selectedNovel || !currentChapter) return;
    
    // 防抖/节流：可以用比较简易的时间间隔，或者直接存，localStorage写入开销极小
    localStorage.setItem(`moxiangge_progress_${selectedNovel._id}`, JSON.stringify({
      chapterId: currentChapter.id,
      chapterTitle: currentChapter.title,
      chapterNumber: currentChapter.number,
      scrollTop: target.scrollTop,
      timestamp: Date.now()
    }));
  }, [selectedNovel, currentChapter]);

  // ========== 章节切换 ==========
  const changeChapter = useCallback(async (chapterId: string) => {
    await loadChapterContent(chapterId);
  }, [loadChapterContent]);

  const prevChapter = useCallback(() => {
    if (!currentChapter || !chapters.length) return;
    const idx = chapters.findIndex(c => c._id === currentChapter.id);
    if (idx > 0) loadChapterContent(chapters[idx - 1]._id);
  }, [currentChapter, chapters, loadChapterContent]);

  const nextChapter = useCallback(() => {
    if (!currentChapter || !chapters.length) return;
    const idx = chapters.findIndex(c => c._id === currentChapter.id);
    if (idx < chapters.length - 1) loadChapterContent(chapters[idx + 1]._id);
  }, [currentChapter, chapters, loadChapterContent]);

  // ========== 阅读器设置 ==========
  const changeFontSize = useCallback((delta: number) => {
    setFontSize(prev => Math.min(24, Math.max(14, prev + delta)));
  }, []);

  const toggleReaderTheme = useCallback(() => {
    setIsDarkMode(prev => !prev);
    document.body.classList.toggle('dark-mode');
  }, []);

  // ========== 赞赏（需要登录） ==========
  const handleDonate = useCallback(async () => {
    if (!checkAuth()) return;
    if (!currentPersona || !selectedNovel) {
      toast.error('请先选择角色');
      return;
    }
    if (donateAmount < 1) {
      toast.error('请输入有效的赞赏金额');
      return;
    }
    try {
      await novelApi.donate(selectedNovel._id, donateAmount, donateMessage);
      toast.success(`赞赏成功！送出 ${donateAmount} 钻石`);
      setShowDonateModal(false);
      setDonateAmount(10);
      setDonateMessage('');
    } catch (error: any) {
      toast.error(error.message || '赞赏失败');
    }
  }, [checkAuth, currentPersona, selectedNovel, donateAmount, donateMessage]);

  // ========== 申请成为作者（需要登录） ==========
  const handleApplyAuthor = useCallback(async () => {
    if (!checkAuth()) return;
    if (!currentPersona) {
      toast.error('请先选择角色');
      return;
    }
    try {
      await novelApi.applyAuthor(currentPersona._id);
      toast.success('申请已提交，等待管理员审核');
      setShowApplyModal(false);
      setApplicationStatus('pending');
    } catch (error: any) {
      toast.error(error.message || '申请失败');
    }
  }, [checkAuth, currentPersona]);

  // ========== 读者期待表 (求书墙) 逻辑 ==========
  const loadAnticipations = useCallback(async () => {
    setLoadingAnticipations(true);
    try {
      const res = await novelApi.getAnticipations();
      setAnticipations(res.list || []);
    } catch (error) {
      console.error('加载求书期待表失败:', error);
    } finally {
      setLoadingAnticipations(false);
    }
  }, []);

  const handleCreateAnticipation = useCallback(async () => {
    if (!checkAuth()) return;
    if (!newAnticipationTitle.trim()) {
      toast.error('期待书名或主题不能为空');
      return;
    }
    if (!newAnticipationDesc.trim()) {
      toast.error('期待的详细要求与剧情描述不能为空');
      return;
    }
    setSubmittingAnticipation(true);
    try {
      const res = await novelApi.createAnticipation({
        title: newAnticipationTitle.trim(),
        description: newAnticipationDesc.trim(),
        tags: newAnticipationTags
      });
      if (res.success) {
        toast.success('发布求书期待成功！墨香阁写手已感知到您的召唤');
        setNewAnticipationTitle('');
        setNewAnticipationDesc('');
        setNewAnticipationTags([]);
        setShowCreateAnticipation(false);
        await loadAnticipations();
      }
    } catch (error: any) {
      toast.error(error.message || '发布求书期待失败');
    } finally {
      setSubmittingAnticipation(false);
    }
  }, [checkAuth, newAnticipationTitle, newAnticipationDesc, newAnticipationTags, loadAnticipations]);

  const handleVoteAnticipation = useCallback(async (id: string) => {
    if (!checkAuth()) return;
    try {
      const res = await novelApi.voteAnticipation(id);
      setAnticipations(prev => prev.map(item => {
        if (item._id === id) {
          const currentUserId = user?._id || '';
          let updatedVotedBy = [...(item.votedBy || [])];
          if (res.hasVoted) {
            if (!updatedVotedBy.includes(currentUserId)) {
              updatedVotedBy.push(currentUserId);
            }
          } else {
            updatedVotedBy = updatedVotedBy.filter(uid => uid !== currentUserId);
          }
          return {
            ...item,
            votes: res.votes,
            votedBy: updatedVotedBy
          };
        }
        return item;
      }));
      toast.success(res.hasVoted ? '已投票支持该创意 👍' : '已取消投票');
    } catch (error: any) {
      toast.error('投票操作失败');
    }
  }, [checkAuth, user]);

  useEffect(() => {
    if (activeNav === 'anticipation') {
      loadAnticipations();
    }
  }, [activeNav, loadAnticipations]);

  // ========== 检查申请状态（有 token 才加载） ==========
  useEffect(() => {
    const checkStatus = async () => {
      if (!hasToken() || !currentPersona) return;
      try {
        const res = await novelApi.getMyApplication(currentPersona._id);
        setApplicationStatus(res.application?.status || null);
      } catch (error) {
        console.error('检查申请状态失败:', error);
      }
    };
    checkStatus();
  }, [currentPersona, hasToken]);

  // ========== 复制书名 ==========
  const handleCopyTitle = useCallback((title: string) => {
    navigator.clipboard.writeText(title);
    toast.success('书名已复制', { icon: '📋' });
  }, []);

  // ========== 计算阅读进度 ==========
  const currentChapterIndex = currentChapter ? chapters.findIndex(c => c._id === currentChapter.id) : -1;
  const progressPercent = useMemo(() => {
    if (chapters.length > 0 && currentChapterIndex >= 0) {
      return Math.round(((currentChapterIndex + 1) / chapters.length) * 100);
    }
    return 0;
  }, [chapters, currentChapterIndex]);

  // 🆕 如果还没准备好，显示加载状态
  if (!authReady) {
    return (
      <div className="flex items-center justify-center min-h-screen" style={{ background: '#f8f4ef' }}>
        <div className="text-center">
          <div className="loading-spinner mx-auto mb-4" style={{ width: '40px', height: '40px', border: '3px solid #d4a574', borderTop: '3px solid transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }}></div>
          <p className="text-gray-500" style={{ color: '#8a7a6a' }}>加载中...</p>
        </div>
      </div>
    );
  }

  // ========== 渲染 ==========
  return (
    <div className="rp-novel-app">
      {/* 导航栏 - 完整保持不变 */}
      <nav className="navbar">
        <div className="container">
          <div className="logo" onClick={() => window.location.href = '/moxiangge'}>
            <i className="fas fa-book-open"></i>
            <h1>墨香阁</h1>
          </div>
          
          <ul className="nav-links">
            <li><a href="#" className={activeNav === 'home' ? 'active' : ''} onClick={(e) => { e.preventDefault(); scrollToSection('hero', 'home'); }}>首页</a></li>
            <li><a href="#novels" className={activeNav === 'library' ? 'active' : ''} onClick={(e) => { e.preventDefault(); scrollToSection('novels', 'library'); }}>书库</a></li>
            <li><a href="#" className={activeNav === 'anticipation' ? 'active' : ''} onClick={(e) => { e.preventDefault(); setActiveNav('anticipation'); }}>期待墙</a></li>
            <li><a href="#about" className={activeNav === 'about' ? 'active' : ''} onClick={(e) => { e.preventDefault(); scrollToSection('about', 'about'); }}>关于</a></li>
          </ul>
          
          {/* 右侧用户菜单 */}
          <div className="nav-right">
            {isLoggedIn ? (
              <button 
                className="btn-chat-return" 
                onClick={() => navigate('/chat')}
              >
                <i className="fas fa-comment-dots"></i> 聊天
              </button>
            ) : (
              <button 
                className="btn-login" 
                onClick={() => {
                  const redirectParam = encodeURIComponent(location.pathname + location.search);
                  navigate(`/login?redirect=${redirectParam}`);
                }}
                style={{
                  background: 'var(--primary-color, #d4a574)',
                  color: '#fff',
                  border: 'none',
                  padding: '8px 20px',
                  borderRadius: '20px',
                  cursor: 'pointer',
                  fontSize: '14px',
                  fontWeight: '500',
                  transition: 'all 0.2s'
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.opacity = '0.85';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.opacity = '1';
                }}
              >
                <i className="fas fa-sign-in-alt"></i> 去登录
              </button>
            )}

            <DiamondBalance size="sm" enabled={isLoggedIn} />
            
            {/* 用户菜单下拉 */}
            <div className="user-menu" ref={userMenuRef}>
              <div className="user-menu-trigger" onClick={() => setShowUserMenu(!showUserMenu)}>
                {isLoggedIn && currentPersona ? (
                  <>
                    <AvatarFrame
                      avatarUrl={currentPersona.avatar || ''}
                      frameName={currentPersona.avatarFrame || currentPersona.equipped?.avatarFrame}
                      size="sm"
                    />
                    <span className="persona-name">{currentPersona.displayName || currentPersona.name}</span>
                    <i className={`fas fa-chevron-${showUserMenu ? 'up' : 'down'}`}></i>
                  </>
                ) : (
                  <span className="persona-name">游客 <i className="fas fa-chevron-down"></i></span>
                )}
              </div>
              
              {showUserMenu && (
                <div className="user-dropdown" onClick={(e) => e.stopPropagation()}>
                  {isLoggedIn ? (
                    <>
                      <div className="current-persona-section">
                        <div className="current-persona-header">
                          <span className="section-title">当前角色</span>
                          <button 
                            className="switch-persona-btn" 
                            onClick={(e) => {
                              e.stopPropagation();
                              setShowPersonaSwitch(true);
                              setShowUserMenu(false);
                            }}
                          >
                            <i className="fas fa-exchange-alt"></i> 切换
                          </button>
                        </div>
                        <div className="current-persona-info">
                          <AvatarFrame
                            avatarUrl={currentPersona?.avatar || ''}
                            frameName={currentPersona?.avatarFrame || currentPersona?.equipped?.avatarFrame}
                            size="md"
                          />
                          <div className="persona-details">
                            <div className="persona-name">{currentPersona?.displayName || currentPersona?.name || '未选择'}</div>
                            <div className="persona-number">#{currentPersona?.sameNameNumber || '?'}</div>
                          </div>
                        </div>
                      </div>

                      <div className="menu-section">
                        <div className="menu-section-header">
                          <i className="fas fa-user-circle"></i> 个人中心
                        </div>
                        <button className="menu-item" onClick={() => { navigate('/moxiangge/favorites'); setShowUserMenu(false); }}>
                          <i className="fas fa-bookmark"></i>
                          <span>我的收藏</span>
                          {favoritesCount > 0 && <span className="badge">{favoritesCount}</span>}
                        </button>
                        <button className="menu-item" onClick={() => { navigate('/moxiangge/follows'); setShowUserMenu(false); }}>
                          <i className="fas fa-users"></i>
                          <span>我的关注</span>
                          {followsCount > 0 && <span className="badge">{followsCount}</span>}
                        </button>
                        {currentPersona && (
                          <button className="menu-item" onClick={() => { navigate(`/persona/${currentPersona._id}`); setShowUserMenu(false); }}>
                            <i className="fas fa-id-card"></i>
                            <span>我的主页</span>
                          </button>
                        )}
                      </div>

                      {currentPersona?.isAuthor ? (
                        <>
                          <div className="menu-divider"></div>
                          <div className="menu-section">
                            <div className="menu-section-header">
                              <i className="fas fa-feather-alt"></i> 作者中心
                            </div>
                            <button className="menu-item author-item" onClick={() => { navigate('/author/dashboard'); setShowUserMenu(false); }}>
                              <i className="fas fa-tachometer-alt"></i>
                              <span>作者控制台</span>
                            </button>
                            <button className="menu-item author-item" onClick={() => { navigate('/moxiangge/create'); setShowUserMenu(false); }}>
                              <i className="fas fa-plus-circle"></i>
                              <span>创建新小说</span>
                            </button>
                          </div>
                        </>
                      ) : (
                        myPersonas.some(p => p.isAuthor) && (
                          <>
                            <div className="menu-divider"></div>
                            <div className="menu-section">
                              <div className="menu-section-header">
                                <i className="fas fa-feather-alt"></i> 作者中心
                              </div>
                              <button 
                                className="menu-item author-item" 
                                onClick={async () => {
                                  const authorPersona = myPersonas.find(p => p.isAuthor);
                                  if (authorPersona) {
                                    await switchPersona(authorPersona);
                                    navigate('/author/dashboard');
                                    setShowUserMenu(false);
                                  }
                                }}
                                style={{ color: 'var(--primary-color)', fontWeight: '600' }}
                              >
                                <i className="fas fa-exchange-alt"></i>
                                <span>切换到作者角色并管理</span>
                              </button>
                            </div>
                          </>
                        )
                      )}

                      {(user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'owner') && (
                        <>
                          <div className="menu-divider"></div>
                          <div className="menu-section">
                            <div className="menu-section-header">
                              <i className="fas fa-shield-alt"></i> 管理面板
                            </div>
                            <button className="menu-item" onClick={() => { navigate('/admin/applications'); setShowUserMenu(false); }}>
                              <i className="fas fa-user-check"></i>
                              <span>作者申请审核</span>
                              {pendingApplicationsCount > 0 && <span className="badge warning">{pendingApplicationsCount}</span>}
                            </button>
                          </div>
                        </>
                      )}

                      <div className="menu-footer">
                        <button className="logout-btn" onClick={handleLogout}>
                          <i className="fas fa-sign-out-alt"></i> 退出登录
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="menu-section">
                        <div className="menu-section-header">
                          <i className="fas fa-info-circle"></i> 访客模式
                        </div>
                        <div className="guest-info" style={{ padding: '12px 16px', color: 'var(--light-text)', fontSize: '14px' }}>
                          <p>您当前以游客身份浏览</p>
                          <p style={{ fontSize: '12px', marginTop: '4px' }}>登录后可收藏、关注、赞赏</p>
                        </div>
                      </div>
                      <div className="menu-footer">
                        <button 
                          className="logout-btn" 
                          onClick={() => {
                            const redirectParam = encodeURIComponent(location.pathname + location.search);
                            navigate(`/login?redirect=${redirectParam}`);
                          }} 
                          style={{ background: 'var(--primary-color)', color: '#fff' }}
                        >
                          <i className="fas fa-sign-in-alt"></i> 去登录
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
            
            {showPersonaSwitch && isLoggedIn && (
              <div className="persona-switch-wrapper" ref={personaPanelRef}>
                <PersonaSwitchPanel
                  personas={myPersonas}
                  currentPersona={currentPersona}
                  onSelect={switchPersona}
                  onClose={() => setShowPersonaSwitch(false)}
                  position="bottom"
                  align="right"
                />
              </div>
            )}
            
            <div className="search-box">
              <Search size={16} />
              <input 
                type="text" 
                placeholder="搜索书名或作者..." 
                value={searchKeyword} 
                onChange={(e) => setSearchKeyword(e.target.value)} 
                onKeyDown={(e) => e.key === 'Enter' && loadNovels(true)} 
              />
              {searchKeyword && (
                <button className="clear-search" onClick={() => setSearchKeyword('')}>
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
        </div>
      </nav>

      {/* 主内容 - 完整保持不变 */}
      <main className="container">
        {activeNav === 'anticipation' ? (
          <section className="anticipation-section animate-fade-in" style={{ padding: '20px 0' }}>
            {/* Header / Intro */}
            <div className="section-header" style={{ marginBottom: '30px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
                <div>
                  <h2 style={{ fontSize: '2rem', display: 'flex', alignItems: 'center', gap: '10px' }}><i className="fas fa-bullhorn" style={{ color: 'var(--primary-color)' }}></i> 读者期待墙</h2>
                  <p style={{ marginTop: '8px', color: 'var(--light-text)' }}>在这里，您可以发表您的求书构想与期待，或对心仪创意投票，助力写手开坑！</p>
                </div>
                <button 
                  className="btn" 
                  onClick={() => {
                    if (checkAuth()) {
                      setShowCreateAnticipation(true);
                    }
                  }}
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', borderRadius: '20px', padding: '10px 24px' }}
                >
                  <Plus size={16} /> 发布求书期待
                </button>
              </div>
            </div>

            {/* Search and Filters */}
            <div className="filters anticipation-filters" style={{ background: 'var(--card-bg)', padding: '24px', borderRadius: '16px', border: '1px solid var(--border-color)', marginBottom: '30px', display: 'flex', flexDirection: 'column', gap: '18px', boxShadow: 'var(--shadow)' }}>
              {/* Search text box */}
              <div style={{ display: 'flex', gap: '10px' }}>
                <div className="search-box" style={{ flex: 1, border: '1px solid var(--border-color)', borderRadius: '24px', padding: '0 16px', background: 'var(--bg-color)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Search size={16} style={{ color: 'var(--light-text)' }} />
                  <input 
                    type="text" 
                    placeholder="按关键词搜索期待标题或描述..." 
                    value={anticipationSearch}
                    onChange={(e) => setAntipationSearch(e.target.value)}
                    style={{ background: 'transparent', border: 'none', outline: 'none', padding: '10px 0', width: '100%', color: 'var(--text-color)', fontSize: '14px' }}
                  />
                  {anticipationSearch && (
                    <button className="clear-search" onClick={() => setAntipationSearch('')} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px' }}>
                      <X size={14} style={{ color: 'var(--light-text)' }} />
                    </button>
                  )}
                </div>
              </div>

              {/* Tag Categories filter chips */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: '500', color: 'var(--text-color)' }}>
                  <Filter size={14} /> 按类型标签筛选 (可多选):
                </div>
                {Object.entries(ANTICIPATION_TAG_CATEGORIES).map(([catKey, cat]) => (
                  <div key={catKey} style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'flex-start', borderBottom: '1px dashed var(--border-color)', paddingBottom: '12px' }}>
                    <span style={{ fontSize: '12px', fontWeight: '600', color: 'var(--primary-color)', minWidth: '100px', marginTop: '6px' }}>{cat.label}:</span>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', flex: 1 }}>
                      {cat.tags.map(tag => {
                        const isSelected = anticipationSelectedTags.includes(tag);
                        return (
                          <button
                            key={tag}
                            className={`tag-filter-chip ${isSelected ? 'active' : ''}`}
                            onClick={() => {
                              if (isSelected) {
                                setAntipationSelectedTags(prev => prev.filter(t => t !== tag));
                              } else {
                                setAntipationSelectedTags(prev => [...prev, tag]);
                              }
                            }}
                            style={{
                              padding: '4px 12px',
                              borderRadius: '14px',
                              fontSize: '12px',
                              border: '1px solid',
                              borderColor: isSelected ? 'var(--primary-color)' : 'var(--border-color)',
                              background: isSelected ? 'rgba(212, 165, 116, 0.15)' : 'var(--bg-color)',
                              color: isSelected ? 'var(--primary-color)' : 'var(--light-text)',
                              cursor: 'pointer',
                              transition: 'all 0.2s',
                              fontWeight: isSelected ? '500' : 'normal'
                            }}
                          >
                            {tag}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
                {anticipationSelectedTags.length > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '6px' }}>
                    <span style={{ fontSize: '12px', color: 'var(--light-text)' }}>
                      已选 <strong>{anticipationSelectedTags.length}</strong> 个筛选标签
                    </span>
                    <button 
                      onClick={() => setAntipationSelectedTags([])}
                      style={{ background: 'none', border: 'none', color: '#ff4d4f', fontSize: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                    >
                      <X size={12} /> 清除全部已选标签
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Anticipation Cards list */}
            {loadingAnticipations ? (
              <div className="loading-placeholder" style={{ padding: '80px' }}>
                <div className="loading-spinner"></div>
                <span>加载创意期待中...</span>
              </div>
            ) : (
              (() => {
                const filtered = anticipations.filter(item => {
                  const matchesSearch = !anticipationSearch || 
                    item.title.toLowerCase().includes(anticipationSearch.toLowerCase()) ||
                    item.description.toLowerCase().includes(anticipationSearch.toLowerCase());
                  
                  const matchesTags = anticipationSelectedTags.length === 0 || 
                    anticipationSelectedTags.some(selectedTag => item.tags && item.tags.includes(selectedTag));
                  
                  return matchesSearch && matchesTags;
                });

                if (filtered.length === 0) {
                  return (
                    <div className="no-results" style={{ padding: '80px', background: 'var(--card-bg)', borderRadius: '16px', border: '1px solid var(--border-color)', textAlign: 'center' }}>
                      <Search size={48} style={{ margin: '0 auto 16px', color: 'var(--light-text)' }} />
                      <h3 style={{ fontSize: '1.2rem', color: 'var(--text-color)', marginBottom: '8px' }}>暂无匹配的求书创意期待</h3>
                      <p style={{ color: 'var(--light-text)' }}>您可以尝试更换搜索条件，或点击右上角发布您的专属期待！</p>
                    </div>
                  );
                }

                return (
                  <div className="anticipation-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '24px' }}>
                    {filtered.map(item => {
                      const hasVoted = item.votedBy && user && item.votedBy.includes(user._id);
                      return (
                        <div 
                          key={item._id} 
                          className="anticipation-card"
                          style={{
                            background: 'var(--card-bg)',
                            borderRadius: '16px',
                            border: '1px solid var(--border-color)',
                            padding: '24px',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between',
                            gap: '15px',
                            transition: 'all 0.3s ease',
                            boxShadow: 'var(--shadow)',
                            cursor: 'default'
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.transform = 'translateY(-4px)';
                            e.currentTarget.style.boxShadow = '0 8px 24px rgba(139, 69, 19, 0.08)';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.transform = 'translateY(0)';
                            e.currentTarget.style.boxShadow = 'var(--shadow)';
                          }}
                        >
                          <div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                              <h3 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--text-color)', fontWeight: '600', lineHeight: '1.4' }}>{item.title}</h3>
                              <span style={{ fontSize: '12px', color: 'var(--light-text)', whiteSpace: 'nowrap', marginLeft: '10px' }}>
                                {new Date(item.createdAt).toLocaleDateString()}
                              </span>
                            </div>
                            <p style={{ fontSize: '14px', color: 'var(--light-text)', lineHeight: '1.6', marginBottom: '16px', whiteSpace: 'pre-line' }}>
                              {item.description}
                            </p>
                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' }}>
                              {item.tags && item.tags.map(tag => (
                                <span 
                                  key={tag} 
                                  className="tag"
                                  style={{
                                    fontSize: '11px',
                                    background: 'var(--bg-color)',
                                    color: 'var(--primary-color)',
                                    padding: '2px 8px',
                                    borderRadius: '8px',
                                    border: '1px solid var(--border-color)'
                                  }}
                                >
                                  {tag}
                                </span>
                              ))}
                            </div>
                          </div>

                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border-color)', paddingTop: '16px', marginTop: 'auto' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <span style={{ fontSize: '13px', color: 'var(--light-text)' }}>推荐人:</span>
                              <span style={{ fontSize: '13px', fontWeight: '500', color: 'var(--text-color)' }}>{item.authorName || '神秘读者'}</span>
                            </div>
                            <button
                              className={`btn-vote ${hasVoted ? 'voted' : ''}`}
                              onClick={() => handleVoteAnticipation(item._id)}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '6px 14px',
                                borderRadius: '20px',
                                border: '1px solid',
                                borderColor: 'var(--primary-color)',
                                background: hasVoted ? 'var(--primary-color)' : 'transparent',
                                color: hasVoted ? '#fff' : 'var(--primary-color)',
                                cursor: 'pointer',
                                fontSize: '13px',
                                fontWeight: '500',
                                transition: 'all 0.2s'
                              }}
                            >
                              <ThumbsUp size={13} />
                              <span>{hasVoted ? '已支持' : '支持创意'}</span>
                              <span style={{ opacity: 0.9, marginLeft: '2px' }}>({item.votes || 0})</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()
            )}
          </section>
        ) : (
          <>
            <section className="hero" id="hero">
              <div className="hero-content">
                <div className="hero-badge">
                  <Sparkles size={14} />
                  <span>书香致远 · 墨韵流长</span>
                </div>
                <h2>墨香阁</h2>
                <p>收录各类优质文学作品，让您在繁忙的生活中寻得一片宁静的阅读天地。<br/>静心阅读，品味文字之美。</p>
                <a href="#novels" className="btn" onClick={(e) => { e.preventDefault(); scrollToSection('novels', 'library'); }}>
                  <BookOpen size={16} />
                  开始阅读
                </a>
              </div>
              <div className="hero-decoration">
                <div className="ink-splash"></div>
                <div className="chinese-ornament">書</div>
              </div>
            </section>

            <section className="novel-section" id="novels">
              <div className="section-header">
                <h2><i className="fas fa-book"></i> 藏书阁</h2>
                <p>精选优质文学作品，持续更新中</p>
              </div>

              <div className="filters">
                <div className="category-tabs">
                  {categories.map(cat => (
                    <button 
                      key={cat} 
                      className={`category-tab ${selectedCategory === cat ? 'active' : ''}`} 
                      onClick={() => setSelectedCategory(cat)}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
                <div className="sort-select">
                  <select value={sortBy} onChange={(e) => setSortBy(e.target.value as any)}>
                    {sortOptions.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="novel-grid">
                {loading && novels.length === 0 ? (
                  <div className="loading-placeholder">
                    <div className="loading-spinner"></div>
                    <span>加载中...</span>
                  </div>
                ) : novels.length === 0 ? (
                  <div className="no-results">
                    <Search size={48} />
                    <h3>未找到相关作品</h3>
                    <p>尝试使用其他关键词搜索</p>
                  </div>
                ) : (
                  novels.map((novel, index) => (
                    <div 
                      key={novel._id} 
                      className="novel-card" 
                      onClick={() => handleOpenNovel(novel._id)}
                      style={{ animationDelay: `${index * 0.05}s` }}
                    >
                      <div className="novel-cover">
                        {novel.cover ? (
                          <img src={novel.cover} alt={novel.title} className="novel-cover-image" style={{ width: '100%', height: '100%', objectFit: 'cover' }} referrerPolicy="no-referrer" />
                        ) : (
                          <i className="fas fa-book"></i>
                        )}
                        <div className="word-count-badge">{formatWordCount(novel.wordCount)}字</div>
                        {isRecentUpdate(novel.updatedAt) && <div className="update-badge">近期更新</div>}
                      </div>
                      <div className="novel-info">
                        <h3>{novel.title}</h3>
                        <div className="novel-meta">
                          <span><i className="fas fa-user-pen"></i> {novel.authorName}</span>
                          <span><i className="fas fa-calendar-alt"></i> {new Date(novel.updatedAt).toLocaleDateString()}</span>
                          <span><i className="fas fa-file-word"></i> {formatWordCount(novel.wordCount)}</span>
                        </div>
                        <p className="novel-description">{novel.description}</p>
                        <div className="novel-tags">
                          {novel.tags.slice(0, 3).map(tag => <span key={tag} className="tag">{tag}</span>)}
                        </div>
                        <button className="btn-outline read-btn">查看详情</button>
                      </div>
                    </div>
                  ))
                )}
                {loading && novels.length > 0 && <div className="loading-more">加载更多...</div>}
              </div>
            </section>

            <section className="about-section" id="about">
              <div className="section-header">
                <h2><i className="fas fa-info-circle"></i> 关于墨香阁</h2>
              </div>
              <div className="about-content">
                <div className="about-text">
                  <p>墨香阁创建于2025年12月21日，是一个专注于文学作品分享与阅读的静态网站。我们致力于提供优雅、舒适的阅读体验，让读者在数字时代依然能够感受到纸质书籍的质感与温度。</p>
                  <p>本站收录的文学作品均为原创或已获得授权，我们尊重每一位作者的创作成果，也欢迎更多作者加入我们，共同打造一个纯净的文学阅读空间。</p>
                  <blockquote>
                    <p>书卷多情似故人，晨昏忧乐每相亲。</p>
                    <footer>—— 于谦《观书》</footer>
                  </blockquote>
                </div>
                <div className="about-stats">
                  <div className="stat-item">
                    <h3>藏书数量</h3>
                    <p>{novels.length}</p>
                  </div>
                  <div className="stat-item">
                    <h3>累计字数</h3>
                    <p>{formatWordCount(totalWords)}</p>
                  </div>
                  <div className="stat-item">
                    <h3>作品分类</h3>
                    <p>6+</p>
                  </div>
                </div>
              </div>
            </section>
          </>
        )}
      </main>

      {/* 页脚 */}
      <footer className="footer" id="contact">
        <div className="container">
          <div className="footer-content">
            <div className="footer-logo">
              <i className="fas fa-book-open"></i>
              <h2>墨香阁</h2>
              <p>优雅阅读，静心品味</p>
            </div>
            <div className="footer-links">
              <h3>快速链接</h3>
              <ul>
                <li><a href="#" onClick={(e) => { e.preventDefault(); scrollToSection('hero', 'home'); }}>首页</a></li>
                <li><a href="#novels" onClick={(e) => { e.preventDefault(); scrollToSection('novels', 'library'); }}>书库</a></li>
                <li><a href="#about" onClick={(e) => { e.preventDefault(); scrollToSection('about', 'about'); }}>关于我们</a></li>
                <li><a href="#" onClick={(e) => { e.preventDefault(); if (checkAuth()) setShowApplyModal(true); }}>成为作者</a></li>
              </ul>
            </div>
            <div className="footer-contact">
              <h3>联系我们</h3>
              <p><i className="fas fa-envelope"></i> zhoyi.lee@gmail.com</p>
              <p><i className="fas fa-map-marker-alt"></i> 暂时无地址</p>
              <p><i className="fas fa-sync-alt"></i> 本站最后更新: {new Date().toLocaleDateString()}</p>
            </div>
          </div>
          <div className="footer-bottom">
            <p>&copy; 2025 墨香阁. 俊毅保留所有权利.</p>
          </div>
        </div>
      </footer>

      {/* 模态框 - 完整保持不变 */}
      {showModal && selectedNovel && (
        <div className="modal" style={{ display: 'flex' }} onClick={() => setShowModal(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <span className="close-modal" onClick={() => setShowModal(false)}>&times;</span>
            <div className="modal-body">
              <div className="modal-novel-cover">
                {selectedNovel.cover ? (
                  <img src={selectedNovel.cover} alt={selectedNovel.title} className="modal-cover-image" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '12px' }} referrerPolicy="no-referrer" />
                ) : (
                  <div className="cover-placeholder">
                    <i className="fas fa-book"></i>
                    <div className="word-count-badge-large">{formatWordCount(selectedNovel.wordCount)}字</div>
                  </div>
                )}
              </div>
              <div className="modal-novel-info">
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
                  <h2 style={{ margin: 0 }}>{selectedNovel.title}</h2>
                  <button 
                    className="btn-icon-small" 
                    onClick={() => handleCopyTitle(selectedNovel.title)}
                    title="复制书名"
                  >
                    <i className="fas fa-copy"></i>
                  </button>
                </div>
                <div className="meta-info">
                  <span><i className="fas fa-user-pen"></i> 作者: {selectedNovel.authorName}</span>
                  <span><i className="fas fa-calendar-alt"></i> 更新: {new Date(selectedNovel.updatedAt).toLocaleDateString()}</span>
                  <span><i className="fas fa-tags"></i> {selectedNovel.category}</span>
                  <span><i className="fas fa-layer-group"></i> {selectedNovel.totalChapters}章</span>
                </div>
                
                {isLoggedIn && currentPersona ? (
                  <div className="author-actions">
                    <button className={`btn-follow ${isFollowing ? 'following' : ''}`} onClick={handleToggleFollow}>
                      <i className={`fas ${isFollowing ? 'fa-user-check' : 'fa-user-plus'}`}></i>
                      {isFollowing ? '已关注' : '关注作者'}
                    </button>
                    <button className="btn-donate" onClick={() => setShowDonateModal(true)}>
                      <i className="fas fa-gem"></i> 赞赏
                    </button>
                  </div>
                ) : (
                  <div className="author-actions login-hint">
                    <span className="text-gray-400 text-sm">
                      <i className="fas fa-lock"></i> 登录后可关注作者和赞赏
                    </span>
                  </div>
                )}

                <div className="novel-stats">
                  <div className="stat-item">
                    <span className="stat-label">总字数</span>
                    <span className="stat-value">{formatWordCount(selectedNovel.wordCount)}字</span>
                  </div>
                  <div className="stat-item">
                    <span className="stat-label">阅读量</span>
                    <span className="stat-value">{selectedNovel.views}</span>
                  </div>
                  <div className="stat-item">
                    <span className="stat-label">点赞</span>
                    <span className="stat-value">{selectedNovel.likes}</span>
                  </div>
                </div>

                {/* 详情页选项卡 */}
                <div className="detail-tabs" style={{ display: 'flex', borderBottom: '1px solid var(--border-color)', marginBottom: '20px', gap: '20px' }}>
                  <button 
                    className={`detail-tab ${detailTab === 'info' ? 'active' : ''}`} 
                    onClick={() => setDetailTab('info')}
                    style={{
                      padding: '10px 0',
                      borderBottom: detailTab === 'info' ? '2px solid var(--primary-color)' : '2px solid transparent',
                      background: 'none',
                      borderTop: 'none',
                      borderLeft: 'none',
                      borderRight: 'none',
                      color: detailTab === 'info' ? 'var(--primary-color)' : 'var(--light-text)',
                      fontWeight: detailTab === 'info' ? '600' : 'normal',
                      cursor: 'pointer',
                      fontSize: '15px'
                    }}
                  >
                    信息详情
                  </button>
                  <button 
                    className={`detail-tab ${detailTab === 'comments' ? 'active' : ''}`} 
                    onClick={() => setDetailTab('comments')}
                    style={{
                      padding: '10px 0',
                      borderBottom: detailTab === 'comments' ? '2px solid var(--primary-color)' : '2px solid transparent',
                      background: 'none',
                      borderTop: 'none',
                      borderLeft: 'none',
                      borderRight: 'none',
                      color: detailTab === 'comments' ? 'var(--primary-color)' : 'var(--light-text)',
                      fontWeight: detailTab === 'comments' ? '600' : 'normal',
                      cursor: 'pointer',
                      fontSize: '15px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px'
                    }}
                  >
                    读者观后感 ({comments.length})
                  </button>
                </div>

                {detailTab === 'info' ? (
                  <>
                    {/* 上次阅读进度恢复 */}
                    {savedProgress && (
                      <div className="resume-reading-banner" style={{
                        background: 'rgba(212, 165, 116, 0.12)',
                        border: '1px solid var(--primary-color)',
                        borderRadius: '12px',
                        padding: '12px 16px',
                        marginBottom: '20px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '12px'
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <Clock size={16} style={{ color: 'var(--primary-color)' }} />
                          <span style={{ fontSize: '13px', color: 'var(--text-color)' }}>
                            您上次读到：<strong>第{savedProgress.chapterNumber}章 {savedProgress.chapterTitle}</strong>
                          </span>
                        </div>
                        <button 
                          className="btn" 
                          onClick={() => {
                            setShowModal(false);
                            loadChapterContent(savedProgress.chapterId, savedProgress.scrollTop);
                            setShowReader(true);
                          }}
                          style={{
                            padding: '6px 14px',
                            fontSize: '12px',
                            borderRadius: '16px'
                          }}
                        >
                          继续阅读
                        </button>
                      </div>
                    )}

                    <p style={{ lineHeight: '1.7', color: 'var(--text-color)' }}>{selectedNovel.description}</p>
                    
                    {chapters.length > 0 && (
                      <div className="chapter-list" style={{ marginTop: '24px' }}>
                        <h4 style={{ fontSize: '16px', fontWeight: '600', marginBottom: '12px', color: 'var(--text-color)' }}>章节目录</h4>
                        <div className="chapters">
                          {chapters.slice(0, 10).map((ch, idx) => (
                            <button key={ch._id} className="chapter-item" onClick={() => { setShowModal(false); loadChapterContent(ch._id); setShowReader(true); }}>
                              第{idx + 1}章 {ch.title}
                            </button>
                          ))}
                          {chapters.length > 10 && <span className="more-chapters">共{chapters.length}章，阅读更多请打开阅读器</span>}
                        </div>
                      </div>
                    )}
                    
                    <div className="modal-actions" style={{ marginTop: '24px' }}>
                      <button className="btn" onClick={handleStartReading}><i className="fas fa-book-reader"></i> 开始阅读</button>
                      {isLoggedIn && currentPersona && (
                        <button className={`btn-outline ${isFavorited ? 'favorited' : ''}`} onClick={handleToggleFavorite}>
                          <i className="fas fa-bookmark"></i>
                          {isFavorited ? '已收藏' : '加入书签'}
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="comments-section" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                    {/* 观后感评论发表表单 */}
                    <div className="add-comment-box" style={{ background: 'var(--bg-color)', padding: '16px', borderRadius: '12px', border: '1px solid var(--border-color)' }}>
                      <textarea
                        placeholder={isLoggedIn ? "看完本书了？快来写写您的观后感与书评吧，限2000字内..." : "请先登录并选择角色后发表评论"}
                        value={newCommentText}
                        onChange={(e) => setNewCommentText(e.target.value)}
                        disabled={!isLoggedIn || submittingComment}
                        style={{
                          width: '100%',
                          minHeight: '80px',
                          border: 'none',
                          outline: 'none',
                          background: 'transparent',
                          resize: 'vertical',
                          color: 'var(--text-color)',
                          fontSize: '14px'
                        }}
                      />
                      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '10px', borderTop: '1px solid var(--border-color)', paddingTop: '10px' }}>
                        <button
                          className="btn"
                          disabled={!isLoggedIn || submittingComment || !newCommentText.trim()}
                          onClick={handleAddComment}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '6px 16px',
                            fontSize: '13px',
                            borderRadius: '16px'
                          }}
                        >
                          <Send size={12} />
                          <span>{submittingComment ? '发表中...' : '提交观后感'}</span>
                        </button>
                      </div>
                    </div>

                    {/* 评论展示列表 */}
                    {loadingComments ? (
                      <div className="text-center" style={{ padding: '30px 0' }}>
                        <div className="loading-spinner mx-auto" style={{ width: '24px', height: '24px' }}></div>
                        <p style={{ fontSize: '13px', color: 'var(--light-text)', marginTop: '8px' }}>加载书评中...</p>
                      </div>
                    ) : comments.length === 0 ? (
                      <div className="text-center" style={{ padding: '40px 0', color: 'var(--light-text)' }}>
                        <MessageSquare size={32} style={{ margin: '0 auto 12px', opacity: 0.5 }} />
                        <p style={{ fontSize: '14px' }}>暂无书评观后感，快来抢沙发吧！</p>
                      </div>
                    ) : (
                      <div className="comments-list" style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxHeight: '400px', overflowY: 'auto', paddingRight: '4px' }}>
                        {comments.map((comment) => {
                          const hasLiked = comment.likedBy && user && comment.likedBy.includes(user._id);
                          return (
                            <div 
                              key={comment._id} 
                              className="comment-item"
                              style={{
                                background: 'var(--bg-color)',
                                border: '1px solid var(--border-color)',
                                borderRadius: '12px',
                                padding: '16px',
                                display: 'flex',
                                gap: '12px',
                                alignItems: 'center'
                              }}
                            >
                              <AvatarFrame
                                avatarUrl={comment.personaId?.avatar || comment.authorAvatar || ''}
                                frameName={comment.personaId?.avatarFrame || comment.personaId?.equipped?.avatarFrame}
                                size="sm"
                              />
                              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                  <span style={{ fontWeight: '600', fontSize: '13px', color: 'var(--text-color)' }}>
                                    {comment.personaId?.displayName || comment.personaId?.name || comment.authorDisplayName || comment.authorName || '读者'}
                                  </span>
                                  <span style={{ fontSize: '11px', color: 'var(--light-text)' }}>
                                    {new Date(comment.createdAt).toLocaleString()}
                                  </span>
                                </div>
                                <p style={{ fontSize: '13px', color: 'var(--text-color)', lineHeight: '1.6', whiteSpace: 'pre-line' }}>
                                  {comment.content}
                                </p>
                                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '4px' }}>
                                  <button
                                    onClick={() => handleLikeComment(comment._id)}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: '4px',
                                      background: 'none',
                                      border: 'none',
                                      color: hasLiked ? 'var(--primary-color)' : 'var(--light-text)',
                                      fontSize: '12px',
                                      cursor: 'pointer',
                                      transition: 'color 0.2s',
                                      padding: '4px 8px',
                                      borderRadius: '4px'
                                    }}
                                    onMouseEnter={(e) => e.currentTarget.style.color = 'var(--primary-color)'}
                                    onMouseLeave={(e) => {
                                      if (!hasLiked) e.currentTarget.style.color = 'var(--light-text)';
                                    }}
                                  >
                                    <ThumbsUp size={12} />
                                    <span>点赞</span>
                                    <span>({comment.likes || 0})</span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {showReader && selectedNovel && currentChapter && (
        <div 
          className={`modal reader-modal ${isReaderAuthorMode ? 'author-mode' : ''}`}
          style={{ display: 'flex' }}
          onClick={() => setShowReader(false)}
        >
          <div className="reader-content" onClick={(e) => e.stopPropagation()}>
            <div className="reader-header">
              <h2>{selectedNovel.title}</h2>
              <div className="reader-controls-header">
                <select className="chapter-select" value={currentChapter.id} onChange={(e) => changeChapter(e.target.value)}>
                  {chapters.map((ch, idx) => (
                    <option key={ch._id} value={ch._id}>第{idx + 1}章 {ch.title}</option>
                  ))}
                </select>
                <div className="reader-settings">
                  <button className="btn-icon" onClick={() => changeFontSize(-1)} title="减小字体"><i className="fas fa-font"></i> -</button>
                  <button className="btn-icon" onClick={() => changeFontSize(1)} title="增大字体"><i className="fas fa-font"></i> +</button>
                  <button className="btn-icon" onClick={toggleReaderTheme} title="切换主题"><i className={`fas ${isDarkMode ? 'fa-sun' : 'fa-moon'}`}></i></button>
                </div>
              </div>
              <span className="close-reader" onClick={() => setShowReader(false)}>&times;</span>
            </div>
            <div className="reader-controls" style={{ position: 'relative' }}>
              <button className="btn-small" onClick={prevChapter} disabled={currentChapterIndex === 0}>
                <i className="fas fa-arrow-left"></i> 上一章
              </button>

              {/* TTS Controls */}
              <div className="tts-control-group" style={{ display: 'flex', alignItems: 'center', gap: '8px', borderLeft: '1px solid var(--border-color)', borderRight: '1px solid var(--border-color)', padding: '0 15px' }}>
                <span style={{ fontSize: '0.85rem', color: 'var(--light-text)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <i className="fas fa-volume-up"></i> 朗读:
                </span>
                {!tts.isPlaying ? (
                  <button className="btn-small btn-primary-light" onClick={() => tts.startReading(0)} title="开始朗读" style={{ borderRadius: '20px', padding: '6px 12px' }}>
                    <i className="fas fa-play"></i> 播放
                  </button>
                ) : tts.isPaused ? (
                  <button className="btn-small btn-success-light" onClick={tts.resume} title="继续朗读" style={{ borderRadius: '20px', padding: '6px 12px' }}>
                    <i className="fas fa-play"></i> 继续
                  </button>
                ) : (
                  <button className="btn-small btn-warning-light" onClick={tts.pause} title="暂停朗读" style={{ borderRadius: '20px', padding: '6px 12px' }}>
                    <i className="fas fa-pause"></i> 暂停
                  </button>
                )}
                
                {tts.isPlaying && (
                  <>
                    <button className="btn-small btn-danger-light" onClick={tts.stop} title="停止朗读" style={{ borderRadius: '20px', padding: '6px 12px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <i className="fas fa-stop"></i> 停止
                    </button>
                    
                    {/* Skip Previous Paragraph */}
                    <button className="btn-icon" onClick={tts.previous} title="上一段" style={{ padding: '4px 8px', fontSize: '0.85rem' }}>
                      <i className="fas fa-step-backward"></i>
                    </button>
                    {/* Skip Next Paragraph */}
                    <button className="btn-icon" onClick={tts.next} title="下一段" style={{ padding: '4px 8px', fontSize: '0.85rem' }}>
                      <i className="fas fa-step-forward"></i>
                    </button>
                  </>
                )}

                {/* Voice Select */}
                {tts.availableVoices.length > 0 && (
                  <select
                    className="voice-select"
                    value={tts.selectedVoice?.name || ''}
                    onChange={(e) => {
                      const voice = tts.availableVoices.find(v => v.name === e.target.value);
                      if (voice) tts.setSelectedVoice(voice);
                    }}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '15px',
                      fontSize: '0.8rem',
                      border: '1px solid var(--border-color)',
                      background: 'var(--card-bg)',
                      color: 'var(--text-color)',
                      maxWidth: '140px',
                      cursor: 'pointer'
                    }}
                    title="选择 AI 阅读声音"
                  >
                    {tts.availableVoices.map((v, idx) => (
                      <option key={`${v.voiceURI || v.name}-${v.lang}-${idx}`} value={v.name}>
                        {v.name.replace('Microsoft', '').replace('Google', '').replace('Desktop', '').trim()}
                      </option>
                    ))}
                  </select>
                )}

                {/* TTS Settings Toggle Button */}
                <button 
                  className={`btn-icon ${showTtsPanel ? 'active' : ''}`}
                  onClick={() => setShowTtsPanel(!showTtsPanel)}
                  title="朗读参数设置"
                  style={{
                    padding: '4px 10px',
                    fontSize: '0.8rem',
                    borderRadius: '15px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    background: showTtsPanel ? 'var(--primary-color)' : 'var(--card-bg)',
                    color: showTtsPanel ? '#fff' : 'var(--text-color)',
                    border: '1px solid var(--border-color)',
                    cursor: 'pointer',
                    transition: 'all 0.2s'
                  }}
                >
                  <i className="fas fa-sliders-h"></i>
                  <span style={{ fontSize: '0.75rem' }}>参数调教</span>
                </button>
              </div>

              {/* TTS Sliding Settings Panel overlay */}
              {showTtsPanel && (
                <div className="tts-settings-overlay-panel" style={{
                  position: 'absolute',
                  top: '55px',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  background: 'var(--card-bg, #ffffff)',
                  border: '1px solid var(--border-color, #e2e8f0)',
                  borderRadius: '12px',
                  padding: '16px',
                  boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
                  zIndex: 1000,
                  width: '300px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                  color: 'var(--text-color)'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '6px' }}>
                    <span style={{ fontWeight: 600, fontSize: '0.85rem' }}>🎧 墨香阁 AI 调教参数</span>
                    <button 
                      onClick={() => setShowTtsPanel(false)} 
                      style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '1rem', color: 'var(--light-text)' }}
                    >
                      &times;
                    </button>
                  </div>
                  
                  {/* Rate Slider */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--light-text)' }}>
                      <span>语速 (Rate):</span>
                      <span style={{ fontWeight: 600, color: 'var(--primary-color)' }}>{tts.rate.toFixed(1)}x</span>
                    </div>
                    <input 
                      type="range" 
                      min="0.5" 
                      max="2.0" 
                      step="0.1" 
                      value={tts.rate} 
                      onChange={(e) => tts.setRate(parseFloat(e.target.value))}
                      style={{ width: '100%', accentColor: 'var(--primary-color)', cursor: 'pointer' }}
                    />
                  </div>

                  {/* Pitch Slider */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--light-text)' }}>
                      <span>音调 (Pitch):</span>
                      <span style={{ fontWeight: 600, color: 'var(--primary-color)' }}>{tts.pitch.toFixed(1)}</span>
                    </div>
                    <input 
                      type="range" 
                      min="0.5" 
                      max="2.0" 
                      step="0.1" 
                      value={tts.pitch} 
                      onChange={(e) => tts.setPitch(parseFloat(e.target.value))}
                      style={{ width: '100%', accentColor: 'var(--primary-color)', cursor: 'pointer' }}
                    />
                  </div>

                  {/* Info helper */}
                  <div style={{ fontSize: '0.7rem', color: 'var(--light-text)', textAlign: 'center', background: 'rgba(196, 139, 42, 0.05)', padding: '6px', borderRadius: '6px' }}>
                    滑动滑块实时调节，偏好已自动同步至本地缓存
                  </div>
                </div>
              )}

              <button className="btn-small" onClick={nextChapter} disabled={currentChapterIndex === 0 ? false : currentChapterIndex === chapters.length - 1}>
                下一章 <i className="fas fa-arrow-right"></i>
              </button>
            </div>
            <div className="reader-body" ref={readerBodyRef} onScroll={handleReaderScroll}>
              <div className="chapter-content" style={{ fontSize: `${fontSize}px` }}>
                <div className="chapter-header">
                  <h3>{currentChapter.title}</h3>
                  <div className="chapter-meta">
                    <span className="chapter-index">第{currentChapter.number}章 / 共{chapters.length}章</span>
                  </div>
                </div>
                <div 
                  className="chapter-text"
                  onCopy={(e) => {
                    if (!isReaderAuthorMode) {
                      e.preventDefault();
                      toast.error('📚 尊重原创，请勿复制', { icon: '📖' });
                      return false;
                    }
                  }}
                  onContextMenu={(e) => {
                    if (!isReaderAuthorMode) {
                      e.preventDefault();
                      return false;
                    }
                  }}
                >
                  {currentChapter.content.split('\n').map((para, idx) => (
                    <p 
                      key={idx} 
                      className={tts.currentParagraphIndex === idx ? 'tts-highlight' : ''}
                      onClick={() => tts.speakParagraph(idx)}
                      title="点击此处开始朗读此段"
                    >
                      {para}
                    </p>
                  ))}
                </div>
              </div>
            </div>
            <div className="reader-footer">
              <div className="progress-info">阅读进度: {progressPercent}%</div>
            </div>
          </div>
        </div>
      )}

      {showApplyModal && (
        <div className="modal" style={{ display: 'flex' }} onClick={() => setShowApplyModal(false)}>
          <div className="modal-content" style={{ maxWidth: '500px' }} onClick={(e) => e.stopPropagation()}>
            <span className="close-modal" onClick={() => setShowApplyModal(false)}>&times;</span>
            <div className="apply-body" style={{ padding: '30px' }}>
              <h2 style={{ color: 'var(--primary-color)', marginBottom: '20px' }}>申请成为作者</h2>
              {myPersonas.some(p => p.isAuthor) ? (
                <div className="approved-message" style={{ textAlign: 'center' }}>
                  <i className="fas fa-check-circle" style={{ fontSize: '3rem', color: 'var(--primary-color)', marginBottom: '15px', display: 'block' }}></i>
                  <p style={{ marginBottom: '20px' }}>您已拥有作者角色：<strong>{myPersonas.find(p => p.isAuthor)?.displayName || myPersonas.find(p => p.isAuthor)?.name}</strong>！</p>
                  <button className="btn" onClick={async () => {
                    const authorPersona = myPersonas.find(p => p.isAuthor);
                    if (authorPersona) {
                      await switchPersona(authorPersona);
                      navigate('/author/dashboard');
                      setShowApplyModal(false);
                    }
                  }}>切换角色并进入作者中心</button>
                </div>
              ) : applicationStatus === 'pending' ? (
                <div className="pending-message">
                  <i className="fas fa-clock"></i>
                  <p>您的申请正在审核中，请耐心等待~</p>
                </div>
              ) : applicationStatus === 'approved' ? (
                <div className="approved-message">
                  <i className="fas fa-check-circle"></i>
                  <p>恭喜！您已经是作者了，快去创作吧！</p>
                  <button className="btn" onClick={() => navigate('/author/dashboard')}>进入作者中心</button>
                </div>
              ) : (
                <>
                  <p style={{ marginBottom: '20px', color: 'var(--light-text)' }}>
                    成为作者需要支付 <strong style={{ color: 'var(--primary-color)' }}>10钻石</strong>，审核通过后即可发布小说。
                  </p>
                  <div className="apply-info">
                    <p><i className="fas fa-check-circle"></i> 可创作最多5本小说</p>
                    <p><i className="fas fa-check-circle"></i> 需要管理员审核</p>
                    <p><i className="fas fa-check-circle"></i> 审核通过后会扣除钻石</p>
                  </div>
                  <div className="modal-actions" style={{ marginTop: '30px' }}>
                    <button className="btn-outline" onClick={() => setShowApplyModal(false)}>取消</button>
                    <button className="btn" onClick={handleApplyAuthor}>提交申请</button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {showDonateModal && selectedNovel && (
        <div className="modal" style={{ display: 'flex' }} onClick={() => setShowDonateModal(false)}>
          <div className="modal-content" style={{ maxWidth: '450px' }} onClick={(e) => e.stopPropagation()}>
            <span className="close-modal" onClick={() => setShowDonateModal(false)}>&times;</span>
            <div className="donate-body" style={{ padding: '30px' }}>
              <h2 style={{ color: 'var(--primary-color)', marginBottom: '20px' }}>赞赏《{selectedNovel.title}》</h2>
              <p style={{ marginBottom: '20px', color: 'var(--light-text)' }}>
                赞赏金额将直接赠送给作者，仅限<strong style={{ color: 'var(--primary-color)' }}>付费钻石</strong>。
              </p>
              <div className="donate-amounts">
                {[5, 10, 20, 50, 100].map(amount => (
                  <button key={amount} className={`donate-amount ${donateAmount === amount ? 'active' : ''}`} onClick={() => setDonateAmount(amount)}>
                    {amount}💎
                  </button>
                ))}
                <div className="custom-amount">
                  <input type="number" placeholder="自定义" value={donateAmount} onChange={(e) => setDonateAmount(parseInt(e.target.value) || 0)} />
                  <span>💎</span>
                </div>
              </div>
              <textarea 
                placeholder="留言（选填）" 
                value={donateMessage} 
                onChange={(e) => setDonateMessage(e.target.value)}
                style={{ width: '100%', marginTop: '20px', padding: '12px', borderRadius: '12px', border: '1px solid var(--border-color)', background: 'var(--card-bg)', color: 'var(--text-color)' }}
                rows={3}
              />
              <div className="modal-actions" style={{ marginTop: '30px' }}>
                <button className="btn-outline" onClick={() => setShowDonateModal(false)}>取消</button>
                <button className="btn" onClick={handleDonate}>确认赞赏 {donateAmount}💎</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showCreateAnticipation && (
        <div className="modal" style={{ display: 'flex', zIndex: 1100 }} onClick={() => setShowCreateAnticipation(false)}>
          <div className="modal-content" style={{ maxWidth: '650px', width: '90%' }} onClick={(e) => e.stopPropagation()}>
            <span className="close-modal" onClick={() => setShowCreateAnticipation(false)}>&times;</span>
            <div style={{ padding: '30px' }}>
              <h2 style={{ color: 'var(--primary-color)', marginBottom: '20px', fontSize: '1.5rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Plus size={20} /> 发布求书期待构想
              </h2>
              <p style={{ color: 'var(--light-text)', fontSize: '14px', marginBottom: '20px' }}>
                将您的奇思妙想、特殊背景、剧情癖好录入到墨香阁期待表，作者们在写新书时会参考高票期待哦！
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {/* Title */}
                <div>
                  <label style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: 'var(--text-color)', marginBottom: '6px' }}>
                    求书期待标题 / 核心梗 <span style={{ color: '#ff4d4f' }}>*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="例：想看无限流背景下的废土基建，主角是冷酷科学家"
                    value={newAnticipationTitle}
                    onChange={(e) => setNewAnticipationTitle(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '10px 14px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-color)',
                      color: 'var(--text-color)',
                      fontSize: '14px',
                      outline: 'none'
                    }}
                  />
                </div>

                {/* Description */}
                <div>
                  <label style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: 'var(--text-color)', marginBottom: '6px' }}>
                    期待的详细描述 / 情感线 / 剧情关系诉求 <span style={{ color: '#ff4d4f' }}>*</span>
                  </label>
                  <textarea
                    placeholder="详细描述您期待的剧情、设定、虐甜程度或男女主张力...越详细越能吸引读者投票和作者眼球哦！"
                    value={newAnticipationDesc}
                    onChange={(e) => setNewAnticipationDesc(e.target.value)}
                    rows={5}
                    style={{
                      width: '100%',
                      padding: '12px 14px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-color)',
                      color: 'var(--text-color)',
                      fontSize: '14px',
                      outline: 'none',
                      resize: 'vertical'
                    }}
                  />
                </div>

                {/* Tags multi-select dropdown */}
                <div style={{ position: 'relative' }}>
                  <label style={{ display: 'block', fontSize: '14px', fontWeight: '600', color: 'var(--text-color)', marginBottom: '6px' }}>
                    关联细分标签 (支持多选，精细匹配)
                  </label>
                  
                  {/* Select Trigger */}
                  <div 
                    onClick={() => setShowTagDropdown(prev => !prev)}
                    style={{
                      minHeight: '42px',
                      padding: '8px 14px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-color)',
                      cursor: 'pointer',
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '6px',
                      alignItems: 'center',
                      justifyContent: 'space-between'
                    }}
                  >
                    {newAnticipationTags.length === 0 ? (
                      <span style={{ color: 'var(--light-text)', fontSize: '14px' }}>点击展开 70+ 细分高定标签库选择标签...</span>
                    ) : (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                        {newAnticipationTags.map(tag => (
                          <span 
                            key={tag} 
                            style={{
                              fontSize: '11px',
                              background: 'var(--primary-color)',
                              color: '#fff',
                              padding: '2px 8px',
                              borderRadius: '6px',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px'
                            }}
                            onClick={(e) => {
                              e.stopPropagation();
                              setNewAnticipationTags(prev => prev.filter(t => t !== tag));
                            }}
                          >
                            {tag} <X size={10} />
                          </span>
                        ))}
                      </div>
                    )}
                    <span style={{ fontSize: '12px', color: 'var(--light-text)' }}>▼</span>
                  </div>

                  {/* Dropdown content */}
                  {showTagDropdown && (
                    <div 
                      ref={tagDropdownRef}
                      style={{
                        position: 'absolute',
                        top: '100%',
                        left: 0,
                        right: 0,
                        marginTop: '6px',
                        background: 'var(--card-bg)',
                        border: '1px solid var(--border-color)',
                        borderRadius: '12px',
                        maxHeight: '250px',
                        overflowY: 'auto',
                        zIndex: 10,
                        boxShadow: '0 10px 25px rgba(0,0,0,0.15)',
                        padding: '16px'
                      }}
                    >
                      {Object.entries(ANTICIPATION_TAG_CATEGORIES).map(([catKey, cat]) => (
                        <div key={catKey} style={{ marginBottom: '14px' }}>
                          <h4 style={{ fontSize: '13px', fontWeight: '600', color: 'var(--primary-color)', borderBottom: '1px solid var(--border-color)', paddingBottom: '4px', marginBottom: '8px' }}>
                            {cat.label}
                          </h4>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: '6px' }}>
                            {cat.tags.map(tag => {
                              const isChecked = newAnticipationTags.includes(tag);
                              return (
                                <label 
                                  key={tag} 
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    fontSize: '12px',
                                    color: 'var(--text-color)',
                                    cursor: 'pointer',
                                    padding: '4px',
                                    borderRadius: '4px',
                                    background: isChecked ? 'rgba(212, 165, 116, 0.1)' : 'transparent',
                                    transition: 'background 0.2s'
                                  }}
                                >
                                  <input 
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => {
                                      if (isChecked) {
                                        setNewAnticipationTags(prev => prev.filter(t => t !== tag));
                                      } else {
                                        setNewAnticipationTags(prev => [...prev, tag]);
                                      }
                                    }}
                                    style={{ accentColor: 'var(--primary-color)' }}
                                  />
                                  <span>{tag}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="modal-actions" style={{ marginTop: '30px', display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
                <button className="btn-outline" onClick={() => setShowCreateAnticipation(false)} style={{ borderRadius: '20px', padding: '8px 20px' }}>取消</button>
                <button 
                  className="btn" 
                  disabled={submittingAnticipation || !newAnticipationTitle.trim() || !newAnticipationDesc.trim()}
                  onClick={handleCreateAnticipation}
                  style={{ borderRadius: '20px', padding: '8px 24px', display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <Send size={14} />
                  <span>{submittingAnticipation ? '发布中...' : '发布期待'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default NovelHome;