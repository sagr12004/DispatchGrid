import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError } from '../api/client.ts';
import { jobsApi, type JobDetail } from '../api/jobs.ts';
import { VisitTracker } from '../components/VisitTracker.tsx';
import {
  Alert,
  Button,
  Card,
  Field,
  Input,
  PriorityBadge,
  StateBadge,
} from '../components/ui.tsx';
import { formatDateTime } from '../lib/format.ts';

const CANCELLABLE = ['PENDING', 'UNASSIGNED', 'ASSIGNED', 'ACCEPTED'];

/** What each step means to the customer. Never names the engineer. */
const HISTORY_LABELS: Record<string, string> = {
  PENDING: 'Request received, waiting to be scheduled',
  UNASSIGNED: 'Needs a dispatcher to look at it',
  ASSIGNED: 'An engineer has been assigned',
  ACCEPTED: 'The visit is confirmed',
  IN_PROGRESS: 'Work started',
  COMPLETED: 'Work finished',
  CANCELLED: 'Request cancelled',
};

function Timeline({ history }: { history: JobDetail['history'] }) {
  return (
    <ol className="space-y-4">
      {history.map((entry, index) => (
        <li key={`${entry.state}-${entry.occurredAt}`} className="flex gap-3">
          <div className="flex flex-col items-center">
            <span
              className={`mt-1 h-2.5 w-2.5 rounded-full ${
                index === history.length - 1 ? 'bg-brand-600' : 'bg-slate-300'
              }`}
            />
            {index < history.length - 1 && <span className="w-px flex-1 bg-slate-200" />}
          </div>
          <div className="pb-1">
            <p className="text-sm text-slate-900">
              {HISTORY_LABELS[entry.state] ?? entry.state}
            </p>
            <p className="text-xs text-slate-500">{formatDateTime(entry.occurredAt)}</p>
            {entry.reason && <p className="mt-1 text-xs text-slate-600">{entry.reason}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function RequestDetailPage() {
  const { reference = '' } = useParams();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [showCancel, setShowCancel] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['job', reference],
    queryFn: () => jobsApi.get(reference),
    // Progress changes while the page is open, so it is re-read rather than left stale.
    refetchInterval: 20_000,
  });

  const cancel = useMutation({
    mutationFn: () => jobsApi.cancel(reference, reason),
    onSuccess: async () => {
      setShowCancel(false);
      await queryClient.invalidateQueries({ queryKey: ['job', reference] });
      await queryClient.invalidateQueries({ queryKey: ['jobs'] });
    },
    onError: (caught) =>
      setError(caught instanceof ApiError ? caught.message : 'Could not cancel.'),
  });

  if (isLoading) return <p className="text-sm text-slate-500">Loading…</p>;
  if (!data) return <p className="text-sm text-red-600">We could not find that request.</p>;

  const job = data.job;

  return (
    <div className="space-y-5">
      <Link to="/requests" className="text-sm text-brand-600 hover:underline">
        ← All requests
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">{job.serviceName}</h1>
          <p className="font-mono text-xs text-slate-400">{job.reference}</p>
        </div>
        <div className="flex gap-2">
          <StateBadge state={job.state} />
          <PriorityBadge priority={job.priority} />
        </div>
      </div>

      {job.safetyEscalated && (
        <Alert tone="warning">
          You told us something dangerous is happening, so this has been escalated and a
          dispatcher is looking at it now. If anyone is at risk, call emergency services.
        </Alert>
      )}

      {job.state === 'ACCEPTED' && <VisitTracker reference={job.reference} />}

      {job.visit && (
        <Card className="border-brand-600/30 bg-brand-50/50">
          <h2 className="font-medium text-slate-900">Your visit</h2>
          <p className="mt-2 text-sm text-slate-700">
            {job.visit.firstName} from {job.visit.trade} is assigned. Expected around{' '}
            {formatDateTime(job.visit.eta)}.
          </p>
          <p className="mt-2 text-xs text-slate-500">
            We share a first name, the trade and, once they accept, the live route. Phone numbers
            stay with the company.
          </p>
        </Card>
      )}

      {job.state === 'UNASSIGNED' && job.unassignedReason && (
        <Alert tone="info">
          <strong>We have not been able to schedule this yet.</strong>
          <br />
          {job.unassignedReason}
        </Alert>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="space-y-3 lg:col-span-2">
          <h2 className="font-medium text-slate-900">What you told us</h2>
          <p className="text-sm text-slate-700">{job.problemDescription}</p>
          {job.additionalNotes && (
            <p className="text-sm text-slate-600">Notes: {job.additionalNotes}</p>
          )}

          <dl className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Address</dt>
              <dd className="text-slate-800">{job.addressLine}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Area</dt>
              <dd className="text-slate-800">{job.zoneName ?? 'Being confirmed'}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Expected on site</dt>
              <dd className="text-slate-800">about {job.estimatedDurationMinutes} minutes</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">We aim to finish by</dt>
              <dd className="text-slate-800">{formatDateTime(job.slaDeadline)}</dd>
            </div>
          </dl>
        </Card>

        <Card>
          <h2 className="mb-4 font-medium text-slate-900">Progress</h2>
          <Timeline history={job.history} />
        </Card>
      </div>

      {CANCELLABLE.includes(job.state) && (
        <Card>
          {!showCancel ? (
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-slate-600">
                No longer need this? You can cancel until work starts.
              </p>
              <Button variant="danger" onClick={() => setShowCancel(true)}>
                Cancel request
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {error && <Alert>{error}</Alert>}
              <Field label="Why are you cancelling?" hint="It helps us improve the service.">
                <Input
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Fixed it myself"
                />
              </Field>
              <div className="flex gap-3">
                <Button
                  variant="danger"
                  disabled={reason.trim().length < 5 || cancel.isPending}
                  onClick={() => cancel.mutate()}
                >
                  {cancel.isPending ? 'Cancelling…' : 'Confirm cancellation'}
                </Button>
                <Button variant="secondary" onClick={() => setShowCancel(false)}>
                  Keep it
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
