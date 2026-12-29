import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  LayoutDashboard,
  Users,
  ListChecks,
  Trash2,
  SlidersHorizontal,
  Sparkles,
  LogOut,
  Sun,
  Moon,
  ChevronRight,
  X,
} from 'lucide-react';
import { tasksApi } from '../../api/tasks';
import { localDayBounds } from '../../lib/stageStyle';
import { useAuthStore } from '../../store/authStore';
import { useThemeStore } from '../../store/themeStore';

const navItems = [
  { icon: LayoutDashboard, label: 'Dashboard', path: '/', adminOnly: false },
  { icon: Users, label: 'Leads', path: '/leads', adminOnly: false },
  { icon: ListChecks, label: 'Follow-ups', path: '/tasks', adminOnly: false },
  { icon: Sparkles, label: 'AI Copilot', path: '/copilot', adminOnly: false },
  { icon: Trash2, label: 'Trash', path: '/trash', adminOnly: false },
  { icon: SlidersHorizontal, label: 'Pipeline settings', path: '/settings/pipeline', adminOnly: true },
];

interface SidebarProps {
  open: boolean;
  onClose: () => void;
}

export const Sidebar = ({ open, onClose }: SidebarProps) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const { isDark, toggleTheme } = useThemeStore();

  const { data: summaryRes } = useQuery({
    queryKey: ['task-summary'],
    queryFn: () => tasksApi.summary(localDayBounds().dayEnd),
    refetchInterval: 60000,
  });
  const overdue = summaryRes?.data?.overdue ?? 0;

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <>
    {open && <div className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={onClose} aria-hidden="true" />}
    <aside
      aria-label="Main navigation"
      className={`fixed left-0 top-0 h-full w-64 lg:w-60 flex flex-col border-r z-40 transition-[transform,visibility] duration-200 lg:translate-x-0 lg:visible ${open ? 'translate-x-0 visible' : '-translate-x-full invisible'}`}
      style={{
        backgroundColor: 'var(--bg-secondary)',
        borderColor: 'var(--border)',
      }}
    >
      {/* Logo */}
      <div className="p-5 border-b" style={{ borderColor: 'var(--border)' }}>
        <div className="flex items-center gap-2.5">
          <img src="/assets/logo-mark.svg" alt="GigFlow" className="w-8 h-8 rounded-lg flex-shrink-0" />
          <span className="font-display font-bold text-lg flex-1" style={{ color: 'var(--text-primary)' }}>
            GigFlow
          </span>
          <button onClick={onClose} aria-label="Close navigation" className="lg:hidden p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800" style={{ color: 'var(--text-secondary)' }}>
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 p-3 space-y-1">
        {navItems.filter((n) => !n.adminOnly || user?.role === 'admin').map(({ icon: Icon, label, path }) => {
          const isActive = path === '/' ? location.pathname === '/' : location.pathname.startsWith(path);
          return (
            <Link
              key={path}
              to={path}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 group ${
                isActive
                  ? 'bg-brand-50 dark:bg-brand-900/20 text-brand-700 dark:text-brand-400'
                  : 'hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
              style={!isActive ? { color: 'var(--text-secondary)' } : {}}
            >
              <Icon className="w-4 h-4 flex-shrink-0" />
              <span className="flex-1">{label}</span>
              {path === '/tasks' && overdue > 0 && (
                <span className="min-w-5 h-5 px-1.5 rounded-full bg-red-500 text-white text-[11px] font-semibold flex items-center justify-center" aria-label={`${overdue} overdue`}>
                  {overdue}
                </span>
              )}
              {isActive && <ChevronRight className="w-3.5 h-3.5 opacity-60" />}
            </Link>
          );
        })}
      </nav>

      {/* Bottom section */}
      <div className="p-3 border-t space-y-1" style={{ borderColor: 'var(--border)' }}>
        {/* Theme toggle */}
        <button
          onClick={toggleTheme}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all hover:bg-slate-50 dark:hover:bg-slate-800"
          style={{ color: 'var(--text-secondary)' }}
        >
          {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          {isDark ? 'Light Mode' : 'Dark Mode'}
        </button>

        {/* User info */}
        <div
          className="px-3 py-2.5 rounded-xl"
          style={{ backgroundColor: 'var(--bg-tertiary)' }}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 bg-brand-700 rounded-full flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
              {user?.name?.[0]?.toUpperCase() ?? 'U'}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                {user?.name}
              </p>
              <p className="text-xs capitalize" style={{ color: 'var(--text-muted)' }}>
                {user?.role}
              </p>
            </div>
          </div>
        </div>

        {/* Logout */}
        <button
          onClick={handleLogout}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-600 dark:hover:text-red-400"
          style={{ color: 'var(--text-secondary)' }}
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>
    </aside>
    </>
  );
};
