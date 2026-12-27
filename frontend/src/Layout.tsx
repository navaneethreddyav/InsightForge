import { NavLink, Outlet } from 'react-router-dom';

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-md px-3 py-2 text-sm font-semibold ${isActive ? 'bg-white/15 text-white' : 'text-emerald-50 hover:bg-white/10'}`;

export default function Layout() {
  return (
    <div className="forge-shell">
      <header className="forge-header">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <NavLink to="/w" className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight">
            <span className="forge-brand-mark" aria-hidden="true">IF</span> InsightForge
          </NavLink>
          <nav aria-label="Main navigation" className="flex flex-wrap gap-2">
            <NavLink to="/w" className={navLinkClass}>Workspace</NavLink>
            {import.meta.env.VITE_INSIGHTFORGE_WORKSPACE !== 'true' && <>
              <NavLink to="/" end className={navLinkClass}>New Report</NavLink>
              <NavLink to="/reports" className={navLinkClass}>Past Reports</NavLink>
            </>}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <Outlet />
      </main>
    </div>
  );
}
