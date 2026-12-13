// client/src/components/onboarding/OnboardingWizard.tsx
import React from 'react';
import { useNavigate } from 'react-router-dom';
import OnboardingModal from './OnboardingModal';

const OnboardingWizard: React.FC = () => {
  const navigate = useNavigate();

  const handleComplete = () => {
    navigate('/chat', { replace: true });
  };

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-sky-50 via-white to-indigo-50 dark:from-slate-950 dark:via-slate-900 dark:to-indigo-950 flex items-center justify-center">
      <OnboardingModal isOpen={true} onComplete={handleComplete} allowSkip={false} />
    </div>
  );
};

export default OnboardingWizard;
