import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { io } from 'socket.io-client';
import { getAccessToken } from '../api/client.ts';
import { jobsApi, type CustomerTracking } from '../api/jobs.ts';
import { Card } from './ui.tsx';
import { RouteMap } from './RouteMap.tsx';

export function VisitTracker({ reference }: { reference: string }) {
  const queryClient = useQueryClient();
  const tracking = useQuery({
    queryKey: ['tracking', reference],
    queryFn: () => jobsApi.tracking(reference),
    retry: false,
  });

  useEffect(() => {
    const token = getAccessToken();
    if (!token) return;
    const socket = io({ auth: { token } });
    socket.emit('watch-job', reference);
    socket.on('tracking', (next: CustomerTracking) => {
      queryClient.setQueryData(['tracking', reference], { tracking: next });
    });
    return () => {
      socket.disconnect();
    };
  }, [reference, queryClient]);

  if (tracking.isLoading) return <p className="text-sm text-slate-500">Loading the route…</p>;
  if (!tracking.data) return null;

  const route = tracking.data.tracking;
  const late = route.delayMinutes > 0;

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-medium text-slate-900">Live route</h2>
          <p className="mt-1 text-sm text-slate-700">
            {route.firstName} from {route.trade} is on the way.
          </p>
        </div>
        <div className="text-right">
          <p className="font-display text-3xl tracking-tight text-slate-900">{route.etaMinutes} min</p>
          <p className="text-xs text-slate-500">to reach you</p>
        </div>
      </div>

      {late && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
          I'll be late by {route.delayMinutes} minutes.
          {route.delayReason ? ` ${route.delayReason}` : ''}
        </p>
      )}

      <RouteMap path={route.path} engineer={route.engineer} destination={route.destination} />

      <p className="text-xs text-slate-500">
        {route.travelSource === 'ROAD'
          ? 'Road route from OpenStreetMap.'
          : 'Straight-line estimate. A road route was not available, so the time uses a city average.'}{' '}
        Driving time about {route.travelMinutes} min
        {late ? `, plus ${route.delayMinutes} min late` : ''}.
      </p>
    </Card>
  );
}
