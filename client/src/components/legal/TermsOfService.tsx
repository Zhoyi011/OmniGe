import React from 'react';
import TermsAndPrivacyModal from './TermsAndPrivacyModal';

const TermsOfService: React.FC = () => {
  return <TermsAndPrivacyModal isStandalone={true} defaultTab="tab1" />;
};

export default TermsOfService;
