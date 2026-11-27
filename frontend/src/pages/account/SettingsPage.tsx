import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { accountApi, type Preferences } from '../../api/account.ts';
import { ApiError } from '../../api/client.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Alert, Button, Card } from '../../components/ui.tsx';
import { useState } from 'react';

function Toggle({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className={`flex items-start justify-between gap-4 ${disabled ? 'opacity-60' : ''}`}>
      <span>
        <span className="block text-sm font-medium text-slate-800">{label}</span>
        <span className="mt-0.5 block text-xs text-slate-500">{hint}</span>
      </span>
      <input
        type="checkbox"
        className="mt-1 h-4 w-4"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

export function SettingsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const customer = user?.role === 'CUSTOMER';

  const prefs = useQuery({
    queryKey: ['account', 'preferences'],
    queryFn: accountApi.preferences,
  });

  const save = useMutation({
    mutationFn: (body: Preferences) => accountApi.savePreferences(body),
    onSuccess: async () => {
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['account', 'preferences'] });
    },
    onError: (caught) =>
      setError(caught instanceof ApiError ? caught.message : 'Could not save preferences.'),
  });

  const current = prefs.data?.preferences;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-3xl tracking-tight text-slate-900">Settings</h1>
        <p className="text-sm text-slate-600">How you want to hear from DispatchGrid.</p>
      </div>

      <Card className="space-y-4">
        {error && <Alert>{error}</Alert>}
        {prefs.isLoading && <p className="text-sm text-slate-500">Loading…</p>}
        {current && (
          <>
            <Toggle
              label="In-app notifications"
              hint="Shown in the bell on this dashboard."
              checked={current.notifyInApp}
              onChange={(notifyInApp) => save.mutate({ ...current, notifyInApp })}
            />
            <Toggle
              label="WhatsApp"
              hint={
                customer
                  ? 'Sent only for your own requests. The company is never messaged this way.'
                  : 'Staff accounts are notified in the app only. WhatsApp is not used here.'
              }
              checked={customer ? current.notifyWhatsapp : false}
              disabled={!customer}
              onChange={(notifyWhatsapp) => save.mutate({ ...current, notifyWhatsapp })}
            />
            <Toggle
              label="SMS"
              hint={
                customer
                  ? 'A text as well as WhatsApp, so a missed chat still reaches you.'
                  : 'Staff accounts are notified in the app only. SMS is not used here.'
              }
              checked={customer ? current.notifySms : false}
              disabled={!customer}
              onChange={(notifySms) => save.mutate({ ...current, notifySms })}
            />
            {save.isSuccess && (
              <p className="text-sm text-green-700">Preferences saved.</p>
            )}
          </>
        )}
        {save.isPending && <Button disabled>Saving…</Button>}
      </Card>
    </div>
  );
}
