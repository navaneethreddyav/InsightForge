import { NavLink, Outlet } from 'react-router-dom';

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-md px-3 py-2 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 ${
    isActive ? 'bg-indigo-600 text-white' : 'text-slate-700 hover:bg-slate-100'
  }`;

export default function Layout() {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3">
          <span className="text-lg font-semibold text-slate-900">InsightForge</span>
          <nav aria-label="Main navigation" className="flex flex-wrap gap-2">
            <NavLink to="/w" className={navLinkClass}>Workspace</NavLink>
            {import.meta.env.VITE_INSIGHTFORGE_WORKSPACE !== 'true' && <>
            <NavLink to="/" end className={navLinkClass}>
              New Report
            </NavLink>
            <NavLink to="/reports" className={navLinkClass}>
              Past Reports
            </NavLink>
            </>}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-8">
        <Outlet />
      </main>
    </div>
  );
}
