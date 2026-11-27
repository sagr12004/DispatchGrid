import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { accountApi } from '../../api/account.ts';
import { Button, Card } from '../../components/ui.tsx';
import { formatDateTime } from '../../lib/format.ts';
import { useAuth } from '../../auth/AuthContext.tsx';

export function NotificationsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const { data, isLoading, error } = useQuery({
    queryKey: ['account', 'notifications'],
    queryFn: accountApi.notifications,
  });

  const markOne = useMutation({
    mutationFn: accountApi.markRead,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['account', 'notifications'] }),
  });

  const markAll = useMutation({
    mutationFn: accountApi.markAllRead,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['account', 'notifications'] }),
  });

  const jobLink = (reference: string | null) => {
    if (!reference) return null;
    if (user?.role === 'CUSTOMER') return `/requests/${reference}`;
    if (user?.role === 'TECHNICIAN') return '/my-work';
    return `/dispatch/jobs/${reference}`;
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl tracking-tight text-slate-900">Notifications</h1>
          <p className="text-sm text-slate-600">
            {user?.role === 'CUSTOMER'
              ? 'Updates about your requests. WhatsApp and SMS go out as well when those channels are on.'
              : 'In-app only. Staff are never messaged on WhatsApp or SMS.'}
          </p>
        </div>
        <Button
          variant="secondary"
          disabled={!data?.unread || markAll.isPending}
          onClick={() => markAll.mutate()}
        >
          Mark all read
        </Button>
      </div>

      {isLoading && <p className="text-sm text-slate-500">Loading…</p>}
      {error && <p className="text-sm text-red-600">Could not load notifications.</p>}

      {data?.notifications.length === 0 && (
        <Card>
          <p className="text-sm text-slate-600">Nothing yet.</p>
        </Card>
      )}

      <div className="space-y-3">
        {data?.notifications.map((item) => {
          const href = jobLink(item.jobReference);
          return (
            <Card key={item.id} className={item.readAt ? '' : 'border-brand-600/40 bg-brand-50/40'}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="font-medium text-slate-900">{item.title}</p>
                <p className="text-xs text-slate-400">{formatDateTime(item.createdAt)}</p>
              </div>
              <p className="mt-1 text-sm text-slate-600">{item.body}</p>
              <div className="mt-3 flex flex-wrap gap-3">
                {href && (
                  <Link to={href} className="text-sm text-brand-600 hover:underline">
                    Open {item.jobReference}
                  </Link>
                )}
                {!item.readAt && (
                  <button
                    type="button"
                    className="text-sm text-slate-500 hover:text-slate-800"
                    onClick={() => markOne.mutate(item.id)}
                  >
                    Mark read
                  </button>
                )}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
