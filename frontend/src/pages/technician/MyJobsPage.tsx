import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ApiError } from '../../api/client.ts';
import { technicianApi, type ProgressUpdate, type TechnicianJob } from '../../api/technician.ts';
import { PlaceMap } from '../../components/PlaceMap.tsx';
import { Alert, Button, Card, Field, PriorityBadge, Textarea } from '../../components/ui.tsx';
import { formatDateTime, formatTime, relativeToNow } from '../../lib/format.ts';

/** The one action that makes sense next, so nothing has to be hunted for on a phone. */
function nextStep(job: TechnicianJob): { update: ProgressUpdate; label: string } | null {
  if (job.assignmentState !== 'ACCEPTED') return null;
  if (job.jobState === 'IN_PROGRESS') return { update: 'COMPLETE', label: 'Mark complete' };
  return { update: 'START_WORK', label: 'Start work' };
}

function JobCard({ job }: { job: TechnicianJob }) {
  const queryClient = useQueryClient();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [lateMinutes, setLateMinutes] = useState('15');
  const [lateReason, setLateReason] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const [shared, setShared] = useState(false);

  const sharing = job.assignmentState === 'ACCEPTED' && job.jobState !== 'IN_PROGRESS';

  useEffect(() => {
    if (!sharing || !navigator.geolocation) return;
    const watch = navigator.geolocation.watchPosition(
      (position) => {
        void technicianApi
          .shareLocation(job.assignmentId, position.coords.latitude, position.coords.longitude)
          .then(() => setShared(true))
          .catch(() => undefined);
      },
      () => undefined,
      { enableHighAccuracy: true, maximumAge: 15_000 },
    );
    return () => navigator.geolocation.clearWatch(watch);
  }, [sharing, job.assignmentId]);

  const refresh = async () => {
    setFailure(null);
    await queryClient.invalidateQueries({ queryKey: ['technician'] });
  };
  const fail = (error: unknown) =>
    setFailure(error instanceof ApiError ? error.message : 'That did not go through.');

  const respond = useMutation({
    mutationFn: ({ decision, why }: { decision: 'ACCEPT' | 'REJECT'; why?: string }) =>
      technicianApi.respond(job.assignmentId, decision, why),
    onSuccess: refresh,
    onError: fail,
  });

  const delay = useMutation({
    mutationFn: () => technicianApi.reportDelay(job.assignmentId, Number(lateMinutes), lateReason.trim()),
    onSuccess: async () => {
      setLateReason('');
      setFailure(null);
      await refresh();
    },
    onError: fail,
  });

  const progress = useMutation({
    mutationFn: (update: ProgressUpdate) => technicianApi.progress(job.assignmentId, update),
    onSuccess: refresh,
    onError: fail,
  });

  const due = relativeToNow(job.plannedStart);
  const step = nextStep(job);
  const busy = respond.isPending || progress.isPending;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium text-slate-900">{job.serviceName}</p>
            <PriorityBadge priority={job.priority} />
          </div>
          <p className="mt-1 text-sm text-slate-600">{job.problemSummary}</p>
        </div>
        <p className="font-mono text-xs text-slate-400">{job.reference}</p>
      </div>

      <div className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-sm">
        <p className="text-slate-800">
          {formatDateTime(job.plannedStart)} – {formatTime(job.plannedEnd)}{' '}
          <span className={due.overdue ? 'text-red-600' : 'text-slate-500'}>({due.text})</span>
        </p>
        <p className="text-slate-600">{job.addressLine}</p>
        {job.assignmentState !== 'COMPLETED' && (
          <PlaceMap latitude={job.latitude} longitude={job.longitude} label={job.addressLine} />
        )}
        <p className="text-slate-500">
          About {job.travelMinutes} min travel · {job.estimatedDurationMinutes} min on site
        </p>
        {job.requiredSkills.length > 0 && (
          <p className="text-slate-500">Needs: {job.requiredSkills.join(', ')}</p>
        )}
      </div>

      {job.safetyNotes && (
        <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          Safety: {job.safetyNotes}
        </p>
      )}

      {job.customerPhone && (
        <p className="mt-3 text-sm text-slate-700">
          {job.customerName} ·{' '}
          <a href={`tel:${job.customerPhone}`} className="text-brand-600 hover:underline">
            {job.customerPhone}
          </a>
        </p>
      )}

      {failure && (
        <div className="mt-3">
          <Alert>{failure}</Alert>
        </div>
      )}

      {job.assignmentState === 'CONFIRMED' && !rejecting && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => respond.mutate({ decision: 'ACCEPT' })}>
            Accept
          </Button>
          <Button variant="danger" disabled={busy} onClick={() => setRejecting(true)}>
            Cannot take it
          </Button>
        </div>
      )}

      {rejecting && (
        <div className="mt-4 space-y-2">
          <Field
            label="Why can you not take it?"
            hint="The office sees this and reschedules the job."
          >
            <Textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="My van has broken down on the ring road."
            />
          </Field>
          <div className="flex gap-2">
            <Button
              variant="danger"
              disabled={reason.trim().length < 5 || busy}
              onClick={() => respond.mutate({ decision: 'REJECT', why: reason.trim() })}
            >
              Send to the office
            </Button>
            <Button variant="secondary" onClick={() => setRejecting(false)}>
              Keep it
            </Button>
          </div>
        </div>
      )}

      {sharing && (
        <div className="mt-4 space-y-3 border-t border-slate-100 pt-3">
          <p className="text-xs text-slate-500">
            {shared
              ? 'Your position is being shared. The customer can see the route.'
              : 'Allow location so the customer can follow the route. Until then they see your usual starting point.'}
          </p>
          <Field label="I'll be late by" hint="The customer sees this on the map.">
            <div className="flex flex-wrap gap-2">
              <select
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                value={lateMinutes}
                onChange={(event) => setLateMinutes(event.target.value)}
              >
                {[5, 10, 15, 20, 30, 45, 60].map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {minutes} minutes
                  </option>
                ))}
              </select>
            </div>
          </Field>
          <Field label="Why">
            <Textarea
              value={lateReason}
              onChange={(event) => setLateReason(event.target.value)}
              placeholder="Traffic on the ring road."
            />
          </Field>
          <Button
            variant="secondary"
            disabled={lateReason.trim().length < 5 || delay.isPending}
            onClick={() => delay.mutate()}
          >
            Tell the customer I'll be late
          </Button>
        </div>
      )}

      {job.assignmentState === 'ACCEPTED' && (
        <div className="mt-4 flex flex-wrap gap-2">
          {job.jobState !== 'IN_PROGRESS' && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => progress.mutate('ON_THE_WAY')}
            >
              On my way
            </Button>
          )}
          {job.jobState !== 'IN_PROGRESS' && (
            <Button variant="secondary" disabled={busy} onClick={() => progress.mutate('ARRIVED')}>
              Arrived
            </Button>
          )}
          {step && (
            <Button disabled={busy} onClick={() => progress.mutate(step.update)}>
              {step.label}
            </Button>
          )}
        </div>
      )}

      {job.assignmentState === 'COMPLETED' && (
        <p className="mt-4 text-sm text-green-700">Completed.</p>
      )}
    </Card>
  );
}

export function MyJobsPage() {
  const overview = useQuery({
    queryKey: ['technician', 'overview'],
    queryFn: technicianApi.overview,
  });
  const jobs = useQuery({ queryKey: ['technician', 'jobs'], queryFn: technicianApi.jobs });

  const stats = overview.data?.overview;
  const waiting = jobs.data?.jobs.filter((job) => job.assignmentState === 'CONFIRMED') ?? [];
  const active =
    jobs.data?.jobs.filter((job) => job.assignmentState === 'ACCEPTED') ?? [];
  const finished =
    jobs.data?.jobs.filter((job) => job.assignmentState === 'COMPLETED') ?? [];

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-brand-700">Engineer</p>
        <h1 className="font-display mt-1 text-3xl tracking-tight text-slate-900">Your work</h1>
        <p className="mt-1 text-sm text-slate-600">
          Only jobs the office has confirmed for you appear here.
        </p>
      </div>

      {stats && (
        <Card className="px-4 py-3">
          <div className="grid grid-cols-3 gap-3 text-center">
            <div>
              <p className="text-2xl font-semibold text-slate-900">{stats.todayRemaining}</p>
              <p className="text-xs text-slate-500">left today</p>
            </div>
            <div>
              <p className="text-2xl font-semibold text-slate-900">{stats.waitingForResponse}</p>
              <p className="text-xs text-slate-500">to respond to</p>
            </div>
            <div>
              <p className="text-2xl font-semibold text-slate-900">{stats.completedThisWeek}</p>
              <p className="text-xs text-slate-500">done this week</p>
            </div>
          </div>
          {stats.nextJobAt && (
            <p className="mt-3 border-t border-slate-100 pt-3 text-center text-xs text-slate-500">
              Next job {formatDateTime(stats.nextJobAt)}
            </p>
          )}
        </Card>
      )}

      {jobs.isLoading && <p className="text-sm text-slate-500">Loading…</p>}
      {jobs.error && <p className="text-sm text-red-600">Could not load your work.</p>}

      {jobs.data?.jobs.length === 0 && (
        <Card>
          <p className="text-sm text-slate-600">
            Nothing assigned to you at the moment. The office will send work through here.
          </p>
        </Card>
      )}

      {waiting.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-medium text-slate-700">Waiting for your answer</h2>
          {waiting.map((job) => <JobCard key={job.assignmentId} job={job} />)}
        </section>
      )}

      {active.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-medium text-slate-700">Accepted</h2>
          {active.map((job) => <JobCard key={job.assignmentId} job={job} />)}
        </section>
      )}

      {finished.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-medium text-slate-700">Finished</h2>
          {finished.map((job) => <JobCard key={job.assignmentId} job={job} />)}
        </section>
      )}
    </div>
  );
}
