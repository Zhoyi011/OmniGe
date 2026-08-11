// client/src/pages/admin/AdminDashboard.tsx
import React from 'react';
import { useNavigate } from 'react-router-dom';
import { AdminDashboardModal } from '../../components/admin/AdminDashboardModal';

export default function AdminDashboard() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center">
      <AdminDashboardModal
        isOpen={true}
        onClose={() => navigate('/chat')}
      />
    </div>
  );
}
