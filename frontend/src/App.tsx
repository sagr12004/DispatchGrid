import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth/AuthContext.tsx';
import { homeFor } from './auth/home.ts';
import type { UserRole } from './api/client.ts';
import { AppShell } from './layout/AppShell.tsx';
import { NotificationsPage } from './pages/account/NotificationsPage.tsx';
import { ProfilePage } from './pages/account/ProfilePage.tsx';
import { SettingsPage } from './pages/account/SettingsPage.tsx';
import { DispatchBoardPage } from './pages/admin/DispatchBoardPage.tsx';
import { EngineersPage } from './pages/admin/EngineersPage.tsx';
import { ScheduleJobPage } from './pages/admin/ScheduleJobPage.tsx';
import { CustomerHomePage } from './pages/customer/HomePage.tsx';
import { NewRequestPage } from './pages/NewRequestPage.tsx';
import { RequestDetailPage } from './pages/RequestDetailPage.tsx';
import { RequestsPage } from './pages/RequestsPage.tsx';
import { SignInPage } from './pages/SignInPage.tsx';
import { AvailabilityPage } from './pages/technician/AvailabilityPage.tsx';
import { MyJobsPage } from './pages/technician/MyJobsPage.tsx';

/**
 * Hides pages from someone who is not signed in. This is a convenience, not security:
 * every route behind it fetches from an API that checks the token again.
 */
function RequireAuth() {
  const { user, loading } = useAuth();
  if (loading) return <p className="p-8 text-sm text-slate-500">Loading…</p>;
  if (!user) return <Navigate to="/signin" replace />;
  return <Outlet />;
}

/**
 * Keeps each role out of the other roles' screens. Again only tidiness: a technician who
 * types the dispatch URL gets 403s from the API regardless of what this does.
 */
function RequireRole({ roles }: { roles: UserRole[] }) {
  const { user } = useAuth();
  if (user && !roles.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />;
  return <Outlet />;
}

function DeskNote() {
  return (
    <div>
      <h1 className="font-display text-3xl tracking-tight text-slate-900">The admin assigns the work</h1>
      <p className="mt-2 text-sm text-slate-600">
        Only the admin sees every request and chooses the engineer. Sign in as the admin to do that.
      </p>
    </div>
  );
}

/** Sends a signed-in user to their own dashboard, and everybody else to the sign-in page. */
function LandingRedirect() {
  const { user, loading } = useAuth();
  if (loading) return <p className="p-8 text-sm text-slate-500">Loading…</p>;
  return <Navigate to={user ? homeFor(user.role) : '/signin'} replace />;
}

export function App() {
  return (
    <Routes>
      <Route path="/signin" element={<SignInPage mode="signin" />} />
      <Route path="/register" element={<SignInPage mode="register" />} />

      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/alerts" element={<Navigate to="/notifications" replace />} />

          <Route element={<RequireRole roles={['CUSTOMER']} />}>
            <Route path="/home" element={<CustomerHomePage />} />
            <Route path="/requests" element={<RequestsPage />} />
            <Route path="/requests/new" element={<NewRequestPage />} />
            <Route path="/requests/:reference" element={<RequestDetailPage />} />
          </Route>

          <Route element={<RequireRole roles={['DISPATCHER']} />}>
            <Route path="/desk" element={<DeskNote />} />
          </Route>

          <Route element={<RequireRole roles={['ADMIN']} />}>
            <Route path="/dispatch" element={<DispatchBoardPage />} />
            <Route path="/dispatch/jobs/:reference" element={<ScheduleJobPage />} />
            <Route path="/dispatch/engineers" element={<EngineersPage />} />
          </Route>

          <Route element={<RequireRole roles={['TECHNICIAN']} />}>
            <Route path="/my-work" element={<MyJobsPage />} />
            <Route path="/my-availability" element={<AvailabilityPage />} />
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<LandingRedirect />} />
    </Routes>
  );
}
