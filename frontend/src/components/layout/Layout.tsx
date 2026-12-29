import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Menu } from 'lucide-react';
import { Sidebar } from './Sidebar';

interface LayoutProps {
  children: ReactNode;
}

export const Layout = ({ children }: LayoutProps) => {
  const { pathname } = useLocation();
  // The drawer is "open for a path": navigating elsewhere closes it without an effect.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const navOpen = openAt === pathname;
  const setNavOpen = (open: boolean) => setOpenAt(open ? pathname : null);
  const menuButton = useRef<HTMLButtonElement>(null);

  // Escape closes the drawer and hands focus back to the button that opened it.
  useEffect(() => {
    if (!navOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpenAt(null);
      menuButton.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [navOpen]);

  return (
    <div className="min-h-screen" style={{ backgroundColor: 'var(--bg-primary)' }}>
      <Sidebar open={navOpen} onClose={() => setNavOpen(false)} />

      {/* Top bar, small screens only */}
      <header
        className="lg:hidden sticky top-0 z-20 flex items-center gap-3 px-4 h-14 border-b"
        style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border)' }}
      >
        <button
          ref={menuButton}
          onClick={() => setNavOpen(true)}
          aria-expanded={navOpen}
          aria-label="Open navigation"
          className="p-2 -ml-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
          style={{ color: 'var(--text-primary)' }}
        >
          <Menu className="w-5 h-5" />
        </button>
        <img src="/assets/logo-mark.svg" alt="" className="w-7 h-7 rounded-lg" />
        <span className="font-display font-bold" style={{ color: 'var(--text-primary)' }}>GigFlow</span>
      </header>

      <main className="lg:ml-60 min-h-screen">
        <div className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 animate-fade-in">{children}</div>
      </main>
    </div>
  );
};
