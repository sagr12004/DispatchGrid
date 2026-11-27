import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError } from '../../api/client.ts';
import { adminApi, type Candidate } from '../../api/dispatch.ts';
import { Alert, Button, Card, Field, PriorityBadge, Textarea } from '../../components/ui.tsx';
import { formatDateTime, formatTime, relativeToNow } from '../../lib/format.ts';

function CandidateCard({
  candidate,
  onConfirm,
  busy,
}: {
  candidate: Candidate;
  onConfirm: (candidate: Candidate) => void;
  busy: boolean;
}) {
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <p className="font-medium text-slate-900">{candidate.fullName}</p>
            <span className="font-mono text-xs text-slate-400">{candidate.employeeCode}</span>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Can start {formatDateTime(candidate.proposedStart)}, finishing{' '}
            {formatTime(candidate.proposedEnd)}
          </p>
          <p className="mt-0.5 text-sm text-slate-600">
            {candidate.distanceKm.toFixed(1)} km away, about {candidate.travelMinutes} min travel
            {candidate.travelSource === 'ESTIMATE' && ' (straight-line estimate)'}
          </p>
        </div>
        <div className="text-right">
          <p className="text-2xl font-semibold text-slate-900">{candidate.score}</p>
          <p className="text-xs text-slate-500">score</p>
        </div>
      </div>

      <ul className="mt-3 space-y-1 border-t border-slate-100 pt-3">
        {candidate.reasons.map((reason) => (
          <li key={reason} className="text-sm text-slate-600">
            · {reason}
          </li>
        ))}
      </ul>

      {candidate.missesSla && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
          This slot finishes after the promised deadline. Allowed, but the customer was told
          sooner.
        </p>
      )}

      <div className="mt-4">
        <Button disabled={busy} onClick={() => onConfirm(candidate)}>
          Confirm {candidate.fullName.split(' ')[0]}
        </Button>
      </div>
    </Card>
  );
}

export function ScheduleJobPage() {
  const { reference = '' } = useParams();
  const queryClient = useQueryClient();
  const [overrideFor, setOverrideFor] = useState<string | null>(null);
  const [overrideReason, setOverrideReason] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const job = useQuery({
    queryKey: ['admin', 'job', reference],
    queryFn: () => adminApi.job(reference),
  });
  const report = useQuery({
    queryKey: ['admin', 'candidates', reference],
    queryFn: () => adminApi.candidates(reference),
    enabled: job.data?.job.state === 'PENDING' || job.data?.job.state === 'UNASSIGNED',
  });

  const assign = useMutation({
    mutationFn: (body: {
      technicianId: string;
      plannedStart: string;
      plannedEnd: string;
      overrideReason?: string;
    }) => adminApi.assign(reference, body),
    onSuccess: async () => {
      setFailure(null);
      setOverrideFor(null);
      setOverrideReason('');
      setDone('Assignment confirmed. The engineer has been notified.');
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
    },
    onError: (error) => {
      setDone(null);
      setFailure(
        error instanceof ApiError ? error.message : 'Could not confirm. Please try again.',
      );
    },
  });

  const detail = job.data?.job;
  const slot = report.data?.candidates[0];

  if (job.isLoading) return <p className="text-sm text-slate-500">Loading…</p>;
  if (!detail) return <p className="text-sm text-red-600">Could not load that request.</p>;

  const due = relativeToNow(detail.slaDeadline);

  return (
    <div className="space-y-5">
      <Link to="/dispatch" className="text-sm text-brand-600 hover:underline">
        ← Back to the board
      </Link>

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-semibold text-slate-900">{detail.serviceName}</h1>
              <PriorityBadge priority={detail.priority} />
            </div>
            <p className="mt-1 text-sm text-slate-600">{detail.problemSummary}</p>
            <p className="mt-2 font-mono text-xs text-slate-400">{detail.reference}</p>
          </div>
          <div className="text-right text-sm">
            <p className={due.overdue ? 'text-red-600' : 'text-slate-600'}>Due {due.text}</p>
            <p className="mt-1 text-slate-500">
              About {detail.estimatedDurationMinutes} min on site
            </p>
          </div>
        </div>

        <dl className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-slate-500">Customer</dt>
            <dd className="text-sm text-slate-800">
              {detail.customerName}
              {detail.customerPhone && ` · ${detail.customerPhone}`}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Address</dt>
            <dd className="text-sm text-slate-800">
              {detail.addressLine}
              {detail.zoneName ? ` (${detail.zoneName})` : ' (outside every service zone)'}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-slate-500">What the customer described</dt>
            <dd className="text-sm text-slate-800">{detail.problemDescription}</dd>
          </div>
          {detail.safetyNotes && (
            <div className="sm:col-span-2">
              <dt className="text-xs text-slate-500">Safety notes</dt>
              <dd className="text-sm text-red-800">{detail.safetyNotes}</dd>
            </div>
          )}
          <div className="sm:col-span-2">
            <dt className="text-xs text-slate-500">Skills this job needs</dt>
            <dd className="text-sm text-slate-800">
              {detail.requiredSkills.join(', ') || 'No specific skill recorded'}
            </dd>
          </div>
        </dl>
      </Card>

      {detail.priorityTrace.length > 0 && (
        <Card>
          <h2 className="font-medium text-slate-900">Why this priority</h2>
          <ul className="mt-2 space-y-1">
            {detail.priorityTrace.map((entry, index) => (
              <li key={`${entry.rule}-${index}`} className="text-sm text-slate-600">
                · {entry.detail}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {done && <Alert tone="info">{done}</Alert>}
      {failure && <Alert>{failure}</Alert>}

      {detail.assignment && (
        <Card>
          <h2 className="font-medium text-slate-900">Assigned</h2>
          <p className="mt-1 text-sm text-slate-700">
            {detail.assignment.technicianName} ({detail.assignment.employeeCode}) ·{' '}
            {formatDateTime(detail.assignment.plannedStart)} to{' '}
            {formatTime(detail.assignment.plannedEnd)}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            Engineer response: {detail.assignment.state.toLowerCase()}
          </p>
          {detail.assignment.selectionReason && (
            <p className="mt-2 text-sm text-slate-600">{detail.assignment.selectionReason}</p>
          )}
          {detail.assignment.overrideReason && (
            <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Override: {detail.assignment.overrideReason}
            </p>
          )}
        </Card>
      )}

      {(detail.state === 'PENDING' || detail.state === 'UNASSIGNED') && (
        <div className="space-y-3">
          <h2 className="font-medium text-slate-900">Who can take this</h2>

          {report.isLoading && <p className="text-sm text-slate-500">Working out who can go…</p>}

          {report.data?.noCandidateExplanation && (
            <Alert tone="warning">{report.data.noCandidateExplanation}</Alert>
          )}

          {report.data?.candidates.map((candidate) => (
            <CandidateCard
              key={candidate.technicianId}
              candidate={candidate}
              busy={assign.isPending}
              onConfirm={(chosen) =>
                assign.mutate({
                  technicianId: chosen.technicianId,
                  plannedStart: chosen.proposedStart,
                  plannedEnd: chosen.proposedEnd,
                })
              }
            />
          ))}

          {report.data && report.data.rejected.length > 0 && (
            <Card>
              <h3 className="font-medium text-slate-900">Not offered, and why</h3>
              <p className="mt-1 text-xs text-slate-500">
                You can still override, but the reason is recorded against the job.
              </p>
              <ul className="mt-3 space-y-3">
                {report.data.rejected.map((rejection) => (
                  <li
                    key={rejection.technicianId}
                    className="border-t border-slate-100 pt-3 first:border-0 first:pt-0"
                  >
                    <p className="text-sm font-medium text-slate-800">
                      {rejection.fullName}{' '}
                      <span className="font-mono text-xs font-normal text-slate-400">
                        {rejection.employeeCode}
                      </span>
                    </p>
                    <p className="mt-0.5 text-sm text-slate-600">{rejection.reason}</p>

                    {overrideFor === rejection.technicianId ? (
                      <div className="mt-3 space-y-2">
                        <Field
                          label="Why are you overriding?"
                          hint="Recorded against the job and visible in the audit trail."
                        >
                          <Textarea
                            value={overrideReason}
                            onChange={(event) => setOverrideReason(event.target.value)}
                            placeholder="The customer asked for the engineer who did the original work."
                          />
                        </Field>
                        <div className="flex gap-2">
                          <Button
                            disabled={overrideReason.trim().length < 10 || assign.isPending || !slot}
                            onClick={() =>
                              slot &&
                              assign.mutate({
                                technicianId: rejection.technicianId,
                                plannedStart: slot.proposedStart,
                                plannedEnd: slot.proposedEnd,
                                overrideReason: overrideReason.trim(),
                              })
                            }
                          >
                            Confirm anyway
                          </Button>
                          <Button variant="secondary" onClick={() => setOverrideFor(null)}>
                            Cancel
                          </Button>
                        </div>
                        {!slot && (
                          <p className="text-xs text-amber-800">
                            No eligible slot exists to borrow a time from, so this override cannot
                            be scheduled automatically.
                          </p>
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setOverrideFor(rejection.technicianId);
                          setOverrideReason('');
                        }}
                        className="mt-2 text-xs text-brand-600 hover:underline"
                      >
                        Assign anyway
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      <Card>
        <h2 className="font-medium text-slate-900">History</h2>
        <ul className="mt-2 space-y-2">
          {detail.history.map((entry, index) => (
            <li key={index} className="text-sm text-slate-600">
              <span className="text-slate-400">{formatDateTime(entry.occurredAt)}</span> ·{' '}
              {entry.state.toLowerCase()}
              {entry.reason && ` — ${entry.reason}`}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
