import React from 'react';
import TermsAndPrivacyModal from './TermsAndPrivacyModal';

interface Props {
  isOpen?: boolean;
  onClose?: () => void;
}

export const PrivacyPolicyModal: React.FC<Props> = ({ isOpen = true, onClose }) => {
  return <TermsAndPrivacyModal isOpen={isOpen} onClose={onClose} defaultTab="tab5" />;
};

export default PrivacyPolicyModal;
