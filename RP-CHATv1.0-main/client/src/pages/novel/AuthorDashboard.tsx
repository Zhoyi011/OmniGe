// client/src/pages/novel/AuthorDashboard.tsx
import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { novelApi } from '../../services/api';
import { usePersona } from '../../hooks/usePersona';
import { useAppData } from '../../contexts/AppDataContext';
import AvatarFrame from '../../components/common/AvatarFrame';
import type { Novel } from '../../types/novel';
import toast from 'react-hot-toast';
import '../../styles/novel.css';

const AuthorDashboard: React.FC = () => {
  const navigate = useNavigate();
  const { currentPersona, refresh: refreshPersona } = usePersona();
  
  // 🔥 从全局获取我的小说数据（自动轮询）
  const { myNovels, refreshNovels } = useAppData();
  
  const [loading, setLoading] = useState(true);
  const [novelSlots, setNovelSlots] = useState(5);
  const [createdCount, setCreatedCount] = useState(0);
  const [showExpandModal, setShowExpandModal] = useState(false);

  // 读者期待数据分析状态
  const [activeTab, setActiveTab] = useState<'novels' | 'analysis'>('novels');
  const [analysisData, setAnalysisData] = useState<{
    tagStats: Array<{ name: string; votes: number }>;
    totalRequests: number;
    totalVotes: number;
    aiReport: string;
  } | null>(null);
  const [loadingAnalysis, setLoadingAnalysis] = useState(false);

  // 获取期待数据分析
  useEffect(() => {
    if (activeTab === 'analysis' && !analysisData) {
      const fetchAnalysis = async () => {
        setLoadingAnalysis(true);
        try {
          const res = await novelApi.getAnticipationAnalysis();
          // API returns sorted tag lists
          setAnalysisData({
            tagStats: res.tagStats || [],
            totalRequests: res.totalRequests || 0,
            totalVotes: res.totalVotes || 0,
            aiReport: res.aiReport || ''
          });
        } catch (error) {
          console.error('获取期待数据看板失败:', error);
          toast.error('无法加载期待数据分析，请重试');
        } finally {
          setLoadingAnalysis(false);
        }
      };
      fetchAnalysis();
    }
  }, [activeTab, analysisData]);

  const renderMarkdown = (text: string) => {
    if (!text) return null;
    return text.split('\n').map((line, index) => {
      if (line.startsWith('### ')) {
        return <h3 key={index} style={{ fontSize: '18px', fontWeight: 'bold', color: 'var(--primary-color)', marginTop: '20px', marginBottom: '10px' }}>{line.replace('### ', '')}</h3>;
      }
      if (line.startsWith('#### ')) {
        return <h4 key={index} style={{ fontSize: '16px', fontWeight: 'bold', color: 'var(--text-color)', marginTop: '16px', marginBottom: '8px' }}>{line.replace('#### ', '')}</h4>;
      }
      if (line.startsWith('##### ')) {
        return <h5 key={index} style={{ fontSize: '14px', fontWeight: 'bold', color: 'var(--text-color)', marginTop: '12px', marginBottom: '6px' }}>{line.replace('##### ', '')}</h5>;
      }
      if (line.startsWith('**') && line.endsWith('**')) {
        return <p key={index} style={{ fontWeight: 'bold', margin: '8px 0', color: 'var(--text-color)' }}>{line.replace(/\*\*/g, '')}</p>;
      }
      if (line.startsWith('- ') || line.startsWith('* ')) {
        const cleaned = line.replace(/^[-*]\s+/, '');
        const boldMatch = cleaned.match(/^\*\*(.*?)\*\*:(.*)/);
        if (boldMatch) {
          return (
            <li key={index} style={{ fontSize: '13px', color: 'var(--text-color)', marginLeft: '16px', marginBottom: '4px', listStyleType: 'disc' }}>
              <strong>{boldMatch[1]}</strong>: {boldMatch[2]}
            </li>
          );
        }
        return (
          <li key={index} style={{ fontSize: '13px', color: 'var(--text-color)', marginLeft: '16px', marginBottom: '4px', listStyleType: 'disc' }}>
            {cleaned}
          </li>
        );
      }
      if (line.trim() === '---') {
        return <hr key={index} style={{ border: 'none', borderTop: '1px solid var(--border-color)', margin: '20px 0' }} />;
      }
      if (line.trim() === '') {
        return <div key={index} style={{ height: '8px' }}></div>;
      }
      
      let parts: React.ReactNode[] = [];
      let temp = line;
      let boldRegex = /\*\*(.*?)\*\*/g;
      let match;
      let lastIdx = 0;
      let count = 0;
      while ((match = boldRegex.exec(temp)) !== null) {
        if (match.index > lastIdx) {
          parts.push(temp.substring(lastIdx, match.index));
        }
        parts.push(<strong key={count++} style={{ color: 'var(--primary-color)' }}>{match[1]}</strong>);
        lastIdx = boldRegex.lastIndex;
      }
      if (lastIdx < temp.length) {
        parts.push(temp.substring(lastIdx));
      }
      
      return (
        <p key={index} style={{ fontSize: '13px', color: 'var(--text-color)', lineHeight: '1.7', margin: '6px 0' }}>
          {parts.length > 0 ? parts : line}
        </p>
      );
    });
  };

  // 检查是否是作者
  useEffect(() => {
    if (currentPersona && !currentPersona.isAuthor) {
      toast.error('您还不是作者，请先申请');
      navigate('/moxiangge');
    }
  }, [currentPersona, navigate]);

  // 🔥 加载我的小说（使用全局数据）
  useEffect(() => {
    const loadMyNovels = async () => {
      if (!currentPersona || !currentPersona.isAuthor) {
        setLoading(false);
        return;
      }
      try {
        const res = await novelApi.getMyNovels(currentPersona._id);
        setNovelSlots(res.novelSlots);
        setCreatedCount(res.createdNovelCount);
        // 🔥 刷新全局数据
        await refreshNovels();
      } catch (error) {
        console.error('加载小说失败:', error);
        toast.error('加载失败');
      } finally {
        setLoading(false);
      }
    };
    loadMyNovels();
  }, [currentPersona, refreshNovels]);

  // 扩展创作名额
  const handleExpandSlot = async () => {
    if (!currentPersona) return;
    try {
      const res = await novelApi.expandNovelSlot(currentPersona._id);
      setNovelSlots(res.novelSlots);
      setCreatedCount(res.createdNovelCount);
      setShowExpandModal(false);
      // 🔥 刷新全局数据
      await refreshNovels();
      toast.success('扩展成功！新增1个创作名额');
    } catch (error: any) {
      toast.error(error.message || '扩展失败');
    }
  };

  // 删除小说
  const handleDeleteNovel = async (novelId: string) => {
    if (!confirm('确定要删除这部小说吗？所有章节也会被删除。')) return;
    try {
      await novelApi.deleteNovel(novelId);
      setCreatedCount(prev => prev - 1);
      // 🔥 刷新全局数据
      await refreshNovels();
      toast.success('小说已删除');
    } catch (error) {
      toast.error('删除失败');
    }
  };

  const formatWordCount = (count: number) => {
    if (count >= 10000) return (count / 10000).toFixed(1) + '万';
    return count.toLocaleString();
  };

  const remainingSlots = novelSlots - createdCount;

  return (
    <div className="rp-novel-app author-dashboard">
      <nav className="navbar">
        <div className="container">
          <div className="logo">
            <i className="fas fa-book-open"></i>
            <h1>墨香阁 - 作者中心</h1>
          </div>
          <button className="btn-outline" onClick={() => navigate('/moxiangge')}>
            <i className="fas fa-arrow-left"></i> 返回书库
          </button>
        </div>
      </nav>

      <main className="container">
        <div className="author-info-card">
          <div className="author-avatar">
            <AvatarFrame
              avatarUrl={currentPersona?.avatar || ''}
              frameName={currentPersona?.avatarFrame || currentPersona?.equipped?.avatarFrame}
              size="xl"
            />
          </div>
          <div className="author-details">
            <h2>{currentPersona?.displayName || currentPersona?.name}</h2>
            <p className="author-bio">{currentPersona?.description}</p>
          </div>
        </div>

        <div className="stats-cards">
          <div className="stat-card">
            <i className="fas fa-book"></i>
            <div className="stat-info">
              <span className="stat-value">{createdCount}</span>
              <span className="stat-label">已创作</span>
            </div>
          </div>
          <div className="stat-card">
            <i className="fas fa-plus-circle"></i>
            <div className="stat-info">
              <span className="stat-value">{remainingSlots}</span>
              <span className="stat-label">剩余名额</span>
            </div>
            {remainingSlots === 0 && (
              <button className="btn-expand" onClick={() => setShowExpandModal(true)}>
                <i className="fas fa-gem"></i> 扩展名额
              </button>
            )}
          </div>
          <div className="stat-card">
            <i className="fas fa-users"></i>
            <div className="stat-info">
              <span className="stat-value">{currentPersona?.followersCount || 0}</span>
              <span className="stat-label">粉丝</span>
            </div>
          </div>
          <div className="stat-card">
            <i className="fas fa-gem"></i>
            <div className="stat-info">
              <span className="stat-value">{currentPersona?.totalDonationIncome || 0}</span>
              <span className="stat-label">赞赏收入</span>
            </div>
          </div>
        </div>

        {/* TAB SWITCHER */}
        <div className="author-tabs" style={{ display: 'flex', borderBottom: '1px solid var(--border-color)', marginBottom: '24px', gap: '24px', marginTop: '10px' }}>
          <button 
            className={`author-tab-btn ${activeTab === 'novels' ? 'active' : ''}`}
            onClick={() => setActiveTab('novels')}
            style={{
              padding: '12px 0',
              borderBottom: activeTab === 'novels' ? '3px solid var(--primary-color)' : '3px solid transparent',
              background: 'none',
              borderTop: 'none',
              borderLeft: 'none',
              borderRight: 'none',
              color: activeTab === 'novels' ? 'var(--primary-color)' : 'var(--light-text)',
              fontWeight: activeTab === 'novels' ? '600' : 'normal',
              cursor: 'pointer',
              fontSize: '16px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              transition: 'all 0.2s'
            }}
          >
            <i className="fas fa-book"></i> 我的作品 ({myNovels.length})
          </button>
          <button 
            className={`author-tab-btn ${activeTab === 'analysis' ? 'active' : ''}`}
            onClick={() => setActiveTab('analysis')}
            style={{
              padding: '12px 0',
              borderBottom: activeTab === 'analysis' ? '3px solid var(--primary-color)' : '3px solid transparent',
              background: 'none',
              borderTop: 'none',
              borderLeft: 'none',
              borderRight: 'none',
              color: activeTab === 'analysis' ? 'var(--primary-color)' : 'var(--light-text)',
              fontWeight: activeTab === 'analysis' ? '600' : 'normal',
              cursor: 'pointer',
              fontSize: '16px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              transition: 'all 0.2s'
            }}
          >
            <i className="fas fa-chart-line"></i> 读者求书期待数据看板
          </button>
        </div>

        {activeTab === 'novels' ? (
          <>
            <div className="dashboard-actions">
              <button className="btn" onClick={() => navigate('/moxiangge/create')}>
                <i className="fas fa-plus"></i> 创建新小说
              </button>
            </div>

            <div className="my-novels">
              <h3><i className="fas fa-book"></i> 我的作品</h3>
              {loading ? (
                <div className="loading-placeholder">加载中...</div>
              ) : myNovels.length === 0 ? (
                <div className="no-results">
                  <i className="fas fa-pen-fancy"></i>
                  <p>还没有作品，点击上方按钮创建第一部小说吧！</p>
                </div>
              ) : (
                <div className="novel-manage-list">
                  {myNovels.map(novel => (
                    <div key={novel._id} className="novel-manage-item">
                      <div className="novel-manage-info">
                        <h4>{novel.title}</h4>
                        <div className="novel-manage-meta">
                          <span><i className="fas fa-layer-group"></i> {novel.totalChapters}章</span>
                          <span><i className="fas fa-file-word"></i> {formatWordCount(novel.wordCount)}字</span>
                          <span><i className="fas fa-eye"></i> {novel.views}阅读</span>
                          <span className={`status ${novel.status === '连载' ? 'ongoing' : 'completed'}`}>
                            {novel.status}
                          </span>
                        </div>
                      </div>
                      <div className="novel-manage-actions">
                        <button className="btn-small" onClick={() => navigate(`/moxiangge/edit/${novel._id}`)}>
                          <i className="fas fa-edit"></i> 编辑
                        </button>
                        <button className="btn-small" onClick={() => navigate(`/moxiangge/${novel._id}/chapters`)}>
                          <i className="fas fa-list"></i> 管理章节
                        </button>
                        <button className="btn-small danger" onClick={() => handleDeleteNovel(novel._id)}>
                          <i className="fas fa-trash"></i> 删除
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="anticipation-dashboard" style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
            {loadingAnalysis ? (
              <div className="text-center" style={{ padding: '60px 0' }}>
                <div className="loading-spinner mx-auto" style={{ width: '36px', height: '36px', border: '3px solid rgba(212, 165, 116, 0.2)', borderTopColor: 'var(--primary-color)' }}></div>
                <p style={{ fontSize: '14px', color: 'var(--light-text)', marginTop: '12px' }}>AI 正在深度研判墨香阁读者期待数据，请稍候...</p>
              </div>
            ) : !analysisData ? (
              <div className="no-results" style={{ padding: '40px 0' }}>
                <i className="fas fa-exclamation-circle" style={{ fontSize: '32px', color: 'var(--light-text)' }}></i>
                <p>暂无求书期待数据，快去墨香阁期待墙发布您的第一个心愿期待吧！</p>
              </div>
            ) : (
              <>
                {/* 期待汇总小卡片 */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
                  <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border-color)', padding: '20px', borderRadius: '12px', display: 'flex', alignItems: 'center', gap: '16px' }}>
                    <div style={{ width: '48px', height: '48px', borderRadius: '50%', background: 'rgba(212, 165, 116, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <i className="fas fa-paper-plane" style={{ color: 'var(--primary-color)', fontSize: '18px' }}></i>
                    </div>
                    <div>
                      <span style={{ fontSize: '12px', color: 'var(--light-text)' }}>读者求书提案</span>
                      <h4 style={{ fontSize: '20px', fontWeight: 'bold', margin: 0, color: 'var(--text-color)' }}>{analysisData.totalRequests} <span style={{ fontSize: '12px', fontWeight: 'normal' }}>份</span></h4>
                    </div>
                  </div>
                  <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border-color)', padding: '20px', borderRadius: '12px', display: 'flex', alignItems: 'center', gap: '16px' }}>
                    <div style={{ width: '48px', height: '48px', borderRadius: '50%', background: 'rgba(212, 165, 116, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <i className="fas fa-fire" style={{ color: '#ff4d4f', fontSize: '18px' }}></i>
                    </div>
                    <div>
                      <span style={{ fontSize: '12px', color: 'var(--light-text)' }}>凝聚读者投票期盼</span>
                      <h4 style={{ fontSize: '20px', fontWeight: 'bold', margin: 0, color: 'var(--text-color)' }}>{analysisData.totalVotes} <span style={{ fontSize: '12px', fontWeight: 'normal' }}>票</span></h4>
                    </div>
                  </div>
                  <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border-color)', padding: '20px', borderRadius: '12px', display: 'flex', alignItems: 'center', gap: '16px' }}>
                    <div style={{ width: '48px', height: '48px', borderRadius: '50%', background: 'rgba(212, 165, 116, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <i className="fas fa-hashtag" style={{ color: 'var(--primary-color)', fontSize: '18px' }}></i>
                    </div>
                    <div>
                      <span style={{ fontSize: '12px', color: 'var(--light-text)' }}>录入细分标签数</span>
                      <h4 style={{ fontSize: '20px', fontWeight: 'bold', margin: 0, color: 'var(--text-color)' }}>{analysisData.tagStats.length} <span style={{ fontSize: '12px', fontWeight: 'normal' }}>类</span></h4>
                    </div>
                  </div>
                </div>

                {/* 两栏：左侧标签热度看板，右侧 AI 指路报告 */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '24px' }}>
                  
                  {/* Left Column: Tag Frequency Distribution */}
                  <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border-color)', borderRadius: '16px', padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <h3 style={{ fontSize: '16px', fontWeight: '600', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-color)' }}>
                      <i className="fas fa-chart-bar" style={{ color: 'var(--primary-color)' }}></i> 期待标签词云热度榜
                    </h3>
                    
                    {analysisData.tagStats.length === 0 ? (
                      <div className="text-center" style={{ padding: '40px 0', color: 'var(--light-text)' }}>
                        暂无标签热度数据
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                        {analysisData.tagStats.slice(0, 10).map((tag, idx) => {
                          const maxVotes = analysisData.tagStats[0]?.votes || 1;
                          const ratio = Math.max(5, (tag.votes / maxVotes) * 100);
                          return (
                            <div key={tag.name} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13px' }}>
                                <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '500', color: 'var(--text-color)' }}>
                                  <span style={{
                                    display: 'inline-flex',
                                    width: '18px',
                                    height: '18px',
                                    borderRadius: '50%',
                                    background: idx < 3 ? 'var(--primary-color)' : 'rgba(212, 165, 116, 0.1)',
                                    color: idx < 3 ? '#fff' : 'var(--light-text)',
                                    fontSize: '10px',
                                    fontWeight: 'bold',
                                    alignItems: 'center',
                                    justifyContent: 'center'
                                  }}>
                                    {idx + 1}
                                  </span>
                                  {tag.name}
                                </span>
                                <span style={{ color: 'var(--primary-color)', fontWeight: '600' }}>{tag.votes} 票</span>
                              </div>
                              <div style={{ width: '100%', height: '8px', background: 'var(--bg-color)', borderRadius: '4px', overflow: 'hidden' }}>
                                <div style={{
                                  width: `${ratio}%`,
                                  height: '100%',
                                  background: idx < 3 ? 'linear-gradient(90deg, var(--primary-color), #f7b731)' : 'var(--primary-color)',
                                  borderRadius: '4px',
                                  transition: 'width 0.5s ease-in-out'
                                }}></div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Right Column: AI Writer Guide Report */}
                  <div style={{ background: 'var(--card-bg)', border: '1px solid var(--border-color)', borderRadius: '16px', padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <h3 style={{ fontSize: '16px', fontWeight: '600', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-color)' }}>
                      <i className="fas fa-magic" style={{ color: 'var(--primary-color)' }}></i> AI 爆款选题与写作研判
                    </h3>
                    <div style={{ maxHeight: '420px', overflowY: 'auto', paddingRight: '8px' }}>
                      {renderMarkdown(analysisData.aiReport)}
                    </div>
                  </div>

                </div>
              </>
            )}
          </div>
        )}
      </main>

      {showExpandModal && (
        <div className="modal" style={{ display: 'flex' }} onClick={() => setShowExpandModal(false)}>
          <div className="modal-content" style={{ maxWidth: '400px' }} onClick={(e) => e.stopPropagation()}>
            <span className="close-modal" onClick={() => setShowExpandModal(false)}>&times;</span>
            <div style={{ padding: '30px', textAlign: 'center' }}>
              <i className="fas fa-gem" style={{ fontSize: '48px', color: 'var(--primary-color)', marginBottom: '20px' }}></i>
              <h3 style={{ marginBottom: '15px' }}>扩展创作名额</h3>
              <p style={{ marginBottom: '20px', color: 'var(--light-text)' }}>
                花费 <strong style={{ color: 'var(--primary-color)' }}>10钻石</strong> 增加1个创作名额
              </p>
              <div className="modal-actions">
                <button className="btn-outline" onClick={() => setShowExpandModal(false)}>取消</button>
                <button className="btn" onClick={handleExpandSlot}>确认扩展</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AuthorDashboard;