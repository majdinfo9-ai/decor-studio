import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { LangToggle, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { useStaff } from '../../lib/auth';
import { useT } from '../../lib/i18n';
import { MaterialsPage } from './Materials';
import { ProjectsPage } from './Projects';
import { SettingsPage } from './Settings';
import { UsersPage } from './Users';

export default function Admin() {
  const user = useStaff();
  const { t } = useT();
  const nav = useNavigate();
  if (!user) return <Spinner />;
  const isAdmin = user.role === 'admin';
  const link = ({ isActive }: { isActive: boolean }) =>
    `rounded-lg px-3 py-2 text-sm font-medium ${isActive ? 'bg-stone-900 text-white' : 'text-stone-700 hover:bg-stone-200'}`;
  return (
    <div className="min-h-full bg-stone-100">
      <header className="sticky top-0 z-30 border-b border-stone-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-2 px-4 py-2">
          <div className="me-4 flex items-center gap-2 font-semibold">
            <img src="/favicon.svg" className="h-7 w-7" alt="" /> {t('appName')}
          </div>
          <nav className="flex flex-wrap gap-1">
            <NavLink to="/admin/projects" className={link}>
              {t('projects')}
            </NavLink>
            {isAdmin && (
              <>
                <NavLink to="/admin/materials" className={link}>
                  {t('materials')}
                </NavLink>
                <NavLink to="/admin/users" className={link}>
                  {t('users')}
                </NavLink>
                <NavLink to="/admin/settings" className={link}>
                  {t('settings')}
                </NavLink>
              </>
            )}
          </nav>
          <div className="ms-auto flex items-center gap-2">
            <span className="hidden text-sm text-stone-500 sm:inline">
              {user.name} · {t(user.role)}
            </span>
            <LangToggle />
            <button
              className="btn-ghost btn-sm"
              onClick={async () => {
                await api('/auth/logout', { method: 'POST' });
                nav('/login');
              }}
            >
              {t('logout')}
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl p-4">
        <Routes>
          <Route path="projects" element={<ProjectsPage user={user} />} />
          {isAdmin && <Route path="materials" element={<MaterialsPage />} />}
          {isAdmin && <Route path="users" element={<UsersPage me={user} />} />}
          {isAdmin && <Route path="settings" element={<SettingsPage />} />}
          <Route path="*" element={<Navigate to="/admin/projects" replace />} />
        </Routes>
      </main>
    </div>
  );
}
