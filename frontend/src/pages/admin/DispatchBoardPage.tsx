import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext.tsx';
import { adminApi, type QueueItem } from '../../api/dispatch.ts';
import { Card, PriorityBadge, Select } from '../../components/ui.tsx';
import { formatDateTime, relativeToNow } from '../../lib/format.ts';

function Stat({
  label,
  value,
  tone = 'plain',
}: {
  label: string;
  value: number;
  tone?: 'plain' | 'warn' | 'bad';
}) {
  const valueStyles = {
    plain: 'text-slate-900',
    warn: 'text-amber-700',
    bad: 'text-red-700',
  }[tone];

  return (
    <Card className="px-4 py-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${valueStyles}`}>{value}</p>
    </Card>
  );
}

/** Dispatcher-facing wording. Unlike the customer badge, this one may name a person. */
const QUEUE_STATE_LABELS: Record<string, string> = {
  PENDING: 'Needs scheduling',
  UNASSIGNED: 'Could not schedule',
  ASSIGNED: 'Awaiting engineer response',
  ACCEPTED: 'Accepted',
  IN_PROGRESS: 'In progress',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

function QueueRow({ job }: { job: QueueItem }) {
  const due = relativeToNow(job.slaDeadline);

  return (
    <Link to={`/dispatch/jobs/${job.reference}`} className="block">
      <Card className="transition hover:border-brand-600">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium text-slate-900">{job.serviceName}</p>
              <PriorityBadge priority={job.priority} />
              {job.safetyEscalated && (
                <span className="rounded-full bg-red-100 px-2.5 py-1 text-xs font-medium text-red-800">
                  Safety escalated
                </span>
              )}
              {job.inconsistencyFlagged && (
                <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-900">
                  Description inconsistent
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-slate-600">
              {job.customerName} · {job.addressLine}
            </p>
            <p className="mt-2 font-mono text-xs text-slate-400">
              {job.reference} · {job.zoneName ?? 'Outside every service zone'}
            </p>
          </div>
          <div className="text-right">
            <p className="text-sm text-slate-700">{QUEUE_STATE_LABELS[job.state] ?? job.state}</p>
            <p className={`mt-1 text-xs ${due.overdue ? 'text-red-600' : 'text-slate-500'}`}>
              Due {due.text}
            </p>
            {job.assignedTo && (
              <p className="mt-1 text-xs text-slate-500">{job.assignedTo}</p>
            )}
          </div>
        </div>
      </Card>
    </Link>
  );
}

export function DispatchBoardPage() {
  const { user } = useAuth();
  const [state, setState] = useState('');
  const [category, setCategory] = useState('');

  const overview = useQuery({ queryKey: ['admin', 'overview'], queryFn: adminApi.overview });
  const queue = useQuery({
    queryKey: ['admin', 'jobs', { state, category }],
    queryFn: () => adminApi.jobs({ state: state || undefined, category: category || undefined }),
  });

  const stats = overview.data?.overview;

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-brand-700">
          {user?.role === 'ADMIN' ? 'Admin' : 'Dispatcher'}
        </p>
        <h1 className="font-display mt-1 text-3xl tracking-tight text-slate-900">All requests</h1>
        <p className="mt-1 text-sm text-slate-600">
          You see every request. An engineer is told only after you confirm them.
        </p>
      </div>

      {stats && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Needs scheduling" value={stats.pending} />
          <Stat
            label="Emergencies waiting"
            value={stats.emergenciesWaiting}
            tone={stats.emergenciesWaiting > 0 ? 'bad' : 'plain'}
          />
          <Stat
            label="Past deadline"
            value={stats.slaBreached}
            tone={stats.slaBreached > 0 ? 'bad' : 'plain'}
          />
          <Stat
            label="Due within 4h"
            value={stats.slaAtRisk}
            tone={stats.slaAtRisk > 0 ? 'warn' : 'plain'}
          />
          <Stat label="In progress" value={stats.inProgress} />
          <Stat label="Engineers active" value={stats.techniciansActive} />
        </div>
      )}

      {stats && stats.skillsAwaitingVerification > 0 && (
        <Card className="border-amber-200 bg-amber-50">
          <p className="text-sm text-amber-900">
            {stats.skillsAwaitingVerification} declared{' '}
            {stats.skillsAwaitingVerification === 1 ? 'skill' : 'skills'} awaiting verification.
            Unverified
            skills count for nothing when scheduling.{' '}
            <Link to="/dispatch/engineers" className="font-medium underline">
              Review them
            </Link>
          </p>
        </Card>
      )}

      <div className="flex flex-wrap gap-3">
        <div className="w-44">
          <Select value={state} onChange={(event) => setState(event.target.value)}>
            <option value="">Every state</option>
            {Object.entries(QUEUE_STATE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-44">
          <Select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">Every trade</option>
            <option value="ELECTRICAL">Electrical</option>
            <option value="PLUMBING">Plumbing</option>
            <option value="AC">Air conditioning</option>
          </Select>
        </div>
      </div>

      {queue.isLoading && <p className="text-sm text-slate-500">Loading…</p>}
      {queue.error && <p className="text-sm text-red-600">Could not load the queue.</p>}

      {queue.data?.jobs.length === 0 && (
        <Card>
          <p className="text-sm text-slate-600">Nothing matches that filter.</p>
        </Card>
      )}

      <div className="space-y-3">
        {queue.data?.jobs.map((job) => <QueueRow key={job.reference} job={job} />)}
      </div>

      {queue.data && queue.data.jobs.length > 0 && (
        <p className="text-xs text-slate-400">
          Ordered by emergency first, then by how soon each deadline falls. Showing{' '}
          {queue.data.jobs.length} of {stats?.total ?? queue.data.jobs.length}. Last refreshed{' '}
          {formatDateTime(new Date().toISOString())}.
        </p>
      )}
    </div>
  );
}
