import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { accountApi } from '../../api/account.ts';
import { jobsApi } from '../../api/jobs.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Button, Card, PriorityBadge, StateBadge } from '../../components/ui.tsx';
import { formatDateTime } from '../../lib/format.ts';

const OPEN = new Set(['PENDING', 'UNASSIGNED', 'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS']);

export function CustomerHomePage() {
  const { user } = useAuth();
  const jobs = useQuery({ queryKey: ['jobs'], queryFn: jobsApi.list });
  const alerts = useQuery({
    queryKey: ['account', 'notifications'],
    queryFn: accountApi.notifications,
  });

  const open = jobs.data?.jobs.filter((job) => OPEN.has(job.state)) ?? [];
  const recent = jobs.data?.jobs.slice(0, 5) ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-brand-700">Customer</p>
          <h1 className="font-display mt-1 text-3xl tracking-tight text-slate-900">
            Hello{user?.fullName ? `, ${user.fullName.split(' ')[0]}` : ''}
          </h1>
          <p className="text-sm text-slate-600">
            Book a visit. The admin chooses the engineer. Once they accept, you can follow them on the map.
          </p>
        </div>
        <Link to="/requests/new">
          <Button>Book a service</Button>
        </Link>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="px-4 py-3">
          <p className="text-xs text-slate-500">Open requests</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">{open.length}</p>
        </Card>
        <Card className="px-4 py-3">
          <p className="text-xs text-slate-500">Unread alerts</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">{alerts.data?.unread ?? 0}</p>
        </Card>
        <Card className="px-4 py-3">
          <p className="text-xs text-slate-500">All requests</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900">{jobs.data?.jobs.length ?? 0}</p>
        </Card>
      </div>

      <div className="flex flex-wrap gap-2">
        <Link to="/requests" className="text-sm text-brand-600 hover:underline">
          See every request
        </Link>
        <span className="text-slate-300">·</span>
        <Link to="/notifications" className="text-sm text-brand-600 hover:underline">
          Notifications
        </Link>
      </div>

      <section className="space-y-3">
        <h2 className="text-sm font-medium text-slate-700">Recent requests</h2>
        {jobs.isLoading && <p className="text-sm text-slate-500">Loading…</p>}
        {recent.length === 0 && !jobs.isLoading && (
          <Card>
            <p className="text-sm text-slate-600">Nothing booked yet.</p>
            <Link to="/requests/new" className="mt-3 inline-block">
              <Button>Raise your first request</Button>
            </Link>
          </Card>
        )}
        {recent.map((job) => (
          <Link key={job.reference} to={`/requests/${job.reference}`} className="block">
            <Card className="transition hover:border-brand-600">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium text-slate-900">{job.serviceName}</p>
                  <p className="mt-0.5 text-sm text-slate-600">{job.addressLine}</p>
                  <p className="mt-2 font-mono text-xs text-slate-400">{job.reference}</p>
                </div>
                <div className="flex flex-col items-end gap-2">
                  <StateBadge state={job.state} />
                  <PriorityBadge priority={job.priority} />
                </div>
              </div>
              <p className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-500">
                Raised {formatDateTime(job.createdAt)}
              </p>
            </Card>
          </Link>
        ))}
      </section>
    </div>
  );
}
