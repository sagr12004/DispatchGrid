import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { jobsApi, type JobSummary } from '../api/jobs.ts';
import { Button, Card, PriorityBadge, StateBadge } from '../components/ui.tsx';

const formatDate = (value: string): string =>
  new Date(value).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

function RequestRow({ job }: { job: JobSummary }) {
  return (
    <Link to={`/requests/${job.reference}`} className="block">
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
          Raised {formatDate(job.createdAt)} · We aim to finish by {formatDate(job.slaDeadline)}
        </p>
      </Card>
    </Link>
  );
}

export function RequestsPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['jobs'],
    queryFn: jobsApi.list,
  });

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-3xl tracking-tight text-slate-900">Your requests</h1>
          <p className="text-sm text-slate-600">Everything you have asked us to look at.</p>
        </div>
        <Link to="/requests/new">
          <Button>New request</Button>
        </Link>
      </div>

      {isLoading && <p className="text-sm text-slate-500">Loading…</p>}
      {error && <p className="text-sm text-red-600">Could not load your requests.</p>}

      {data?.jobs.length === 0 && (
        <Card>
          <p className="text-sm text-slate-600">
            You have not raised anything yet. When you do, you will be able to follow its
            progress here.
          </p>
          <Link to="/requests/new" className="mt-3 inline-block">
            <Button>Raise your first request</Button>
          </Link>
        </Card>
      )}

      <div className="space-y-3">
        {data?.jobs.map((job) => <RequestRow key={job.reference} job={job} />)}
      </div>
    </div>
  );
}
