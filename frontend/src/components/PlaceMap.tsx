import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

/** One place on OpenStreetMap. Used so an engineer can see where the job is. */
export function PlaceMap({ latitude, longitude, label }: { latitude: number; longitude: number; label: string }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    const map = L.map(node, { zoomControl: true, attributionControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map);
    L.circleMarker([latitude, longitude], {
      radius: 9,
      color: '#b45309',
      fillColor: '#f59e0b',
      fillOpacity: 1,
    })
      .addTo(map)
      .bindTooltip(label);
    map.setView([latitude, longitude], 14);
    return () => {
      map.remove();
    };
  }, [latitude, longitude, label]);

  return <div ref={host} className="mt-3 h-48 w-full overflow-hidden rounded-xl" />;
}
