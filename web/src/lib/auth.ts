import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Role } from '../../../shared/types';
import { api } from './api';

export interface StaffUser {
  id: string;
  email: string;
  role: Role;
  name: string;
}

export function useStaff(): StaffUser | null {
  const [user, setUser] = useState<StaffUser | null>(null);
  const nav = useNavigate();
  useEffect(() => {
    api<{ user: StaffUser | null }>('/auth/me')
      .then((r) => {
        if (!r.user) nav('/login', { replace: true });
        else setUser(r.user);
      })
      .catch(() => nav('/login', { replace: true }));
  }, [nav]);
  return user;
}
