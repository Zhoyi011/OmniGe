// client/src/pages/admin/AdminDashboard.tsx
import React from 'react';
import { Navigate } from 'react-router-dom';
import { AdminWorkbench } from '../../components/admin/AdminWorkbench';
import { usePermissions } from '../../hooks/usePermissions';
import { useSmartBack } from '../../hooks/useSmartBack';

export default function AdminDashboard() {
  const { isAdmin, loading } = usePermissions();
  const { goBack } = useSmartBack('/chat');

  if (loading) {
    return (
      <div
        data-unified-ui="true"
        className="min-h-[100dvh] bg-slate-50 dark:bg-slate-950 flex items-center justify-center"
      >
        <div className="w-8 h-8 border-2 border-sky-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!isAdmin) {
    return <Navigate to="/chat" replace />;
  }

  return <AdminWorkbench onClose={() => goBack()} />;
}
