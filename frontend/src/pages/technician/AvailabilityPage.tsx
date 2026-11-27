import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError } from '../../api/client.ts';
import { technicianApi } from '../../api/technician.ts';
import { Alert, Button, Card, Field, Input, Select, Textarea } from '../../components/ui.tsx';
import { DAY_NAMES, formatDateTime } from '../../lib/format.ts';

const KINDS = [
  { value: 'SICK', label: 'Unwell' },
  { value: 'LEAVE', label: 'Leave' },
  { value: 'TRAINING', label: 'Training' },
  { value: 'EMERGENCY', label: 'Personal emergency' },
  { value: 'OTHER', label: 'Something else' },
];

export function AvailabilityPage() {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState('SICK');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const [clashes, setClashes] = useState<string[] | null>(null);

  const profile = useQuery({ queryKey: ['technician', 'profile'], queryFn: technicianApi.profile });
  const periods = useQuery({
    queryKey: ['technician', 'unavailability'],
    queryFn: technicianApi.unavailability,
  });

  const report = useMutation({
    mutationFn: () =>
      technicianApi.reportUnavailable({
        kind,
        startsAt: new Date(startsAt).toISOString(),
        endsAt: new Date(endsAt).toISOString(),
        reason: reason.trim() || undefined,
      }),
    onSuccess: async (result) => {
      setFailure(null);
      setClashes(result.clashingJobs);
      setStartsAt('');
      setEndsAt('');
      setReason('');
      await queryClient.invalidateQueries({ queryKey: ['technician'] });
    },
    onError: (error) => {
      setClashes(null);
      setFailure(error instanceof ApiError ? error.message : 'Could not record that.');
    },
  });

  const me = profile.data?.profile;
  const ready = startsAt !== '' && endsAt !== '' && new Date(startsAt) < new Date(endsAt);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-3xl tracking-tight text-slate-900">Your availability</h1>
        <p className="text-sm text-slate-600">
          Tell the office when you cannot work. Scheduling respects it straight away.
        </p>
      </div>

      {me && (
        <Card>
          <p className="font-medium text-slate-900">
            {me.fullName}{' '}
            <span className="font-mono text-xs font-normal text-slate-400">{me.employeeCode}</span>
          </p>
          <p className="mt-1 text-sm text-slate-600">
            {me.experienceYears} years experience · {me.zones.join(', ') || 'No zone assigned'}
          </p>
          <dl className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Approved skills</dt>
              <dd className="text-slate-800">{me.approvedSkills.join(', ') || 'None yet'}</dd>
            </div>
            {me.pendingSkills.length > 0 && (
              <div>
                <dt className="text-xs text-slate-500">Awaiting verification</dt>
                <dd className="text-amber-800">
                  {me.pendingSkills.join(', ')} — you will not be scheduled on these until the
                  office approves them.
                </dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-slate-500">Working hours</dt>
              <dd className="text-slate-800">
                {me.shifts.length === 0
                  ? 'No shift pattern set, so you cannot be scheduled.'
                  : me.shifts
                      .map(
                        (shift) =>
                          `${DAY_NAMES[shift.dayOfWeek]?.slice(0, 3)} ${shift.startTime.slice(0, 5)}–${shift.endTime.slice(0, 5)}`,
                      )
                      .join(', ')}
              </dd>
            </div>
          </dl>
        </Card>
      )}

      <Card>
        <h2 className="font-medium text-slate-900">Report time off</h2>

        <div className="mt-3 space-y-3">
          <Field label="Reason type">
            <Select value={kind} onChange={(event) => setKind(event.target.value)}>
              {KINDS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="From">
              <Input
                type="datetime-local"
                value={startsAt}
                onChange={(event) => setStartsAt(event.target.value)}
              />
            </Field>
            <Field label="Until">
              <Input
                type="datetime-local"
                value={endsAt}
                onChange={(event) => setEndsAt(event.target.value)}
              />
            </Field>
          </div>

          <Field label="Anything the office should know" hint="Optional.">
            <Textarea value={reason} onChange={(event) => setReason(event.target.value)} />
          </Field>

          {failure && <Alert>{failure}</Alert>}

          {clashes && (
            <Alert tone={clashes.length > 0 ? 'warning' : 'info'}>
              {clashes.length === 0
                ? 'Recorded. You had nothing booked in that window.'
                : `Recorded. You had ${clashes.length} job(s) booked then (${clashes.join(', ')}). ` +
                  'The office has been told and will reschedule them — they have not been moved automatically.'}
            </Alert>
          )}

          <Button disabled={!ready || report.isPending} onClick={() => report.mutate()}>
            Report it
          </Button>
        </div>
      </Card>

      {periods.data && periods.data.periods.length > 0 && (
        <Card>
          <h2 className="font-medium text-slate-900">Already recorded</h2>
          <ul className="mt-2 space-y-2">
            {periods.data.periods.map((period) => (
              <li key={period.id} className="text-sm text-slate-600">
                <span className="text-slate-400">
                  {formatDateTime(period.startsAt)} – {formatDateTime(period.endsAt)}
                </span>{' '}
                · {period.kind.toLowerCase()}
                {period.reason && ` — ${period.reason}`}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
