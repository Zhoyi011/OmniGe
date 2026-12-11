// client/src/pages/admin/AdminDashboard.tsx
import React from 'react';
import { AdminDashboardModal } from '../../components/admin/AdminDashboardModal';
import { useSmartBack } from '../../hooks/useSmartBack';

export default function AdminDashboard() {
  const { goBack } = useSmartBack('/chat');

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center">
      <AdminDashboardModal
        isOpen={true}
        onClose={() => goBack()}
      />
    </div>
  );
}
