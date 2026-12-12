// client/src/components/admin/AdminDashboardModal.tsx
import React from 'react';
import { AdminWorkbench } from './AdminWorkbench';

interface AdminDashboardModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AdminDashboardModal: React.FC<AdminDashboardModalProps> = ({
  isOpen,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[9990] overflow-y-auto bg-slate-50 dark:bg-slate-950">
      <AdminWorkbench onClose={onClose} />
    </div>
  );
};
