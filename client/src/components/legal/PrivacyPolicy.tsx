import React from 'react';
import TermsAndPrivacyModal from './TermsAndPrivacyModal';

const PrivacyPolicy: React.FC = () => {
  return <TermsAndPrivacyModal isStandalone={true} defaultTab="tab5" />;
};

export default PrivacyPolicy;
