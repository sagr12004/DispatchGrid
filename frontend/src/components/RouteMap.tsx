import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { RoutePoint } from '../api/jobs.ts';

type RouteMapProps = {
  path: RoutePoint[];
  engineer: RoutePoint;
  destination: RoutePoint;
};

/** Leaflet's default marker images break under Vite, so the pins are drawn as circles. */
export function RouteMap({ path, engineer, destination }: RouteMapProps) {
  const host = useRef<HTMLDivElement>(null);
  const signature = path
    .map((point) => `${point.latitude.toFixed(5)},${point.longitude.toFixed(5)}`)
    .join(';');

  useEffect(() => {
    const node = host.current;
    if (!node) return;

    const map = L.map(node, { zoomControl: true, attributionControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);

    const line = path.map((point) => [point.latitude, point.longitude] as [number, number]);
    const route = L.polyline(line, { color: '#2563eb', weight: 5 }).addTo(map);
    L.circleMarker([engineer.latitude, engineer.longitude], {
      radius: 9,
      color: '#1d4ed8',
      fillColor: '#3b82f6',
      fillOpacity: 1,
    })
      .addTo(map)
      .bindTooltip('Engineer');
    L.circleMarker([destination.latitude, destination.longitude], {
      radius: 9,
      color: '#b45309',
      fillColor: '#f59e0b',
      fillOpacity: 1,
    })
      .addTo(map)
      .bindTooltip('Your address');

    map.fitBounds(route.getBounds().pad(0.3));

    return () => {
      map.remove();
    };
    // signature is the coordinates; rebuilding the map on every parent render would flicker.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  return <div ref={host} className="h-72 w-full overflow-hidden rounded-xl" />;
}
