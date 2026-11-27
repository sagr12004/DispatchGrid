import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError } from '../../api/client.ts';
import { adminApi, type TechnicianListItem } from '../../api/dispatch.ts';
import { Alert, Button, Card, Field, Input } from '../../components/ui.tsx';
import { useAuth } from '../../auth/AuthContext.tsx';
import { formatDateTime } from '../../lib/format.ts';

function EngineerCard({ engineer }: { engineer: TechnicianListItem }) {
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <p className="font-medium text-slate-900">{engineer.fullName}</p>
            <span className="font-mono text-xs text-slate-400">{engineer.employeeCode}</span>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {engineer.experienceYears} years experience ·{' '}
            {engineer.zones.join(', ') || 'No zone assigned'}
          </p>
          <p className="mt-2 text-sm text-slate-600">
            {engineer.approvedSkills.join(', ') || 'No approved skills'}
          </p>
          {engineer.pendingSkills.length > 0 && (
            <p className="mt-1 text-sm text-amber-800">
              Awaiting verification: {engineer.pendingSkills.join(', ')}
            </p>
          )}
        </div>
        <div className="text-right text-sm">
          <p className="text-slate-700">{engineer.jobsToday} today</p>
          <p className="mt-1 text-slate-500">{engineer.openJobs} open</p>
          {engineer.status !== 'ACTIVE' && (
            <p className="mt-1 text-xs text-slate-500">{engineer.status.toLowerCase()}</p>
          )}
        </div>
      </div>
    </Card>
  );
}

export function EngineersPage() {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);

  const engineers = useQuery({
    queryKey: ['admin', 'technicians'],
    queryFn: adminApi.technicians,
  });
  const verifications = useQuery({
    queryKey: ['admin', 'verifications'],
    queryFn: adminApi.verifications,
    enabled: can('skill:verify'),
  });

  const decide = useMutation({
    mutationFn: ({
      id,
      decision,
      reason,
    }: {
      id: string;
      decision: 'APPROVED' | 'REJECTED';
      reason: string;
    }) => adminApi.decideVerification(id, decision, reason),
    onSuccess: async () => {
      setFailure(null);
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
    },
    onError: (error) =>
      setFailure(error instanceof ApiError ? error.message : 'Could not record that decision.'),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight text-slate-900">Engineers</h1>
        <p className="text-sm text-slate-600">
          Who works where, what they are qualified for, and how loaded they are today.
        </p>
      </div>

      {failure && <Alert>{failure}</Alert>}

      {can('skill:verify') && verifications.data && verifications.data.verifications.length > 0 && (
        <Card className="border-amber-200">
          <h2 className="font-medium text-slate-900">Skills awaiting verification</h2>
          <p className="mt-1 text-sm text-slate-600">
            A declared skill counts for nothing until it is approved here. Nobody is scheduled on
            an unapproved skill.
          </p>

          <ul className="mt-4 space-y-4">
            {verifications.data.verifications.map((item) => {
              const reason = reasons[item.technicianSkillId] ?? '';
              return (
                <li
                  key={item.technicianSkillId}
                  className="border-t border-slate-100 pt-4 first:border-0 first:pt-0"
                >
                  <p className="text-sm font-medium text-slate-800">
                    {item.skillName} — {item.technicianName}{' '}
                    <span className="font-mono text-xs font-normal text-slate-400">
                      {item.employeeCode}
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Declared {formatDateTime(item.declaredAt)} · {item.documentCount} document
                    {item.documentCount === 1 ? '' : 's'} uploaded
                    {item.requiresVerification && ' · certificate required for this skill'}
                  </p>

                  <div className="mt-3 space-y-2">
                    <Field label="Decision reason" hint="Kept in the audit trail with your name.">
                      <Input
                        value={reason}
                        onChange={(event) =>
                          setReasons((current) => ({
                            ...current,
                            [item.technicianSkillId]: event.target.value,
                          }))
                        }
                        placeholder="Certificate checked against the issuing body."
                      />
                    </Field>
                    <div className="flex gap-2">
                      <Button
                        disabled={reason.trim().length < 5 || decide.isPending}
                        onClick={() =>
                          decide.mutate({
                            id: item.technicianSkillId,
                            decision: 'APPROVED',
                            reason: reason.trim(),
                          })
                        }
                      >
                        Approve
                      </Button>
                      <Button
                        variant="danger"
                        disabled={reason.trim().length < 5 || decide.isPending}
                        onClick={() =>
                          decide.mutate({
                            id: item.technicianSkillId,
                            decision: 'REJECTED',
                            reason: reason.trim(),
                          })
                        }
                      >
                        Reject
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {engineers.isLoading && <p className="text-sm text-slate-500">Loading…</p>}
      {engineers.error && <p className="text-sm text-red-600">Could not load the engineers.</p>}

      <div className="space-y-3">
        {engineers.data?.technicians.map((engineer) => (
          <EngineerCard key={engineer.id} engineer={engineer} />
        ))}
      </div>
    </div>
  );
}
