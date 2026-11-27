export const formatDateTime = (value: string): string =>
  new Date(value).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

export const formatTime = (value: string): string =>
  new Date(value).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

/** "in 3h 20m" or "2h 10m overdue", which reads faster than a timestamp under pressure. */
export function relativeToNow(value: string): { text: string; overdue: boolean } {
  const diffMinutes = Math.round((new Date(value).getTime() - Date.now()) / 60_000);
  const overdue = diffMinutes < 0;
  const total = Math.abs(diffMinutes);
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  const span = hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
  return { text: overdue ? `${span} overdue` : `in ${span}`, overdue };
}

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
