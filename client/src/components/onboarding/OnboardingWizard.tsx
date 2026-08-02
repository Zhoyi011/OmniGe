// client/src/components/onboarding/OnboardingWizard.tsx
import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import OnboardingModal from './OnboardingModal';

const OnboardingWizard: React.FC = () => {
  const navigate = useNavigate();

  // 检查是否已完成引导
  useEffect(() => {
    const checkOnboarding = async () => {
      const token = localStorage.getItem('token');
      if (!token) {
        navigate('/');
        return;
      }
      
      try {
        const API_BASE = import.meta.env.VITE_API_BASE || '/api';
        const res = await fetch(`${API_BASE}/user/onboarding-status`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json();
        
        // 如果已完成引导，直接跳转
        if (data.onboarded) {
          navigate('/chat', { replace: true });
        }
      } catch (error) {
        console.error('检查引导状态失败:', error);
      }
    };
    
    checkOnboarding();
  }, [navigate]);

  const handleComplete = () => {
    navigate('/chat', { replace: true });
  };

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center">
      <OnboardingModal isOpen={true} onComplete={handleComplete} />
    </div>
  );
};

export default OnboardingWizard;