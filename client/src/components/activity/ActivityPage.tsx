// client/src/components/activity/ActivityPage.tsx
import React, { useState, useEffect } from 'react';
import { ActivityCenterModal } from './ActivityCenterModal';
import { authApi } from '../../services/api';

export const ActivityPage: React.FC = () => {
  const [userRole, setUserRole] = useState('user');

  useEffect(() => {
    const fetchUserRole = async () => {
      try {
        const u = await authApi.getMe();
        if (u && u.role) {
          setUserRole(u.role);
        }
      } catch (e) {
        console.error('获取用户角色失败', e);
      }
    };
    fetchUserRole();
  }, []);

  return (
    <div className="w-full h-full min-h-screen bg-slate-950">
      <ActivityCenterModal
        isOpen={true}
        onClose={() => {
          if (window.history.length > 1) {
            window.history.back();
          } else {
            window.location.href = '/chat';
          }
        }}
        userRole={userRole}
      />
    </div>
  );
};

export default ActivityPage;
