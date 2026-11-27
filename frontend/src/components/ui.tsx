import type { ButtonHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import type { InputHTMLAttributes, TextareaHTMLAttributes } from 'react';
import type { JobState } from '../api/jobs.ts';

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm ${className}`}>
      {children}
    </div>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger';
};

export function Button({ variant = 'primary', className = '', ...props }: ButtonProps) {
  const styles = {
    primary: 'bg-brand-600 text-white hover:bg-brand-700',
    secondary: 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
    danger: 'border border-red-300 bg-white text-red-700 hover:bg-red-50',
  }[variant];

  return (
    <button
      {...props}
      className={`rounded-xl px-4 py-2.5 text-sm font-medium transition
        disabled:cursor-not-allowed disabled:opacity-50 ${styles} ${className}`}
    />
  );
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      {hint && <span className="mt-0.5 block text-xs text-slate-500">{hint}</span>}
      <div className="mt-1.5">{children}</div>
      {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
    </label>
  );
}

const inputStyles =
  'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 ' +
  'outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100';

export const Input = (props: InputHTMLAttributes<HTMLInputElement>) => (
  <input {...props} className={inputStyles} />
);

export const Textarea = (props: TextareaHTMLAttributes<HTMLTextAreaElement>) => (
  <textarea {...props} className={`${inputStyles} min-h-24 resize-y`} />
);

export const Select = (props: SelectHTMLAttributes<HTMLSelectElement>) => (
  <select {...props} className={`${inputStyles} bg-white`} />
);

export function Alert({
  tone = 'error',
  children,
}: {
  tone?: 'error' | 'warning' | 'info';
  children: ReactNode;
}) {
  const styles = {
    error: 'border-red-200 bg-red-50 text-red-800',
    warning: 'border-amber-200 bg-amber-50 text-amber-900',
    info: 'border-blue-200 bg-blue-50 text-blue-900',
  }[tone];

  return <div className={`rounded-lg border px-4 py-3 text-sm ${styles}`}>{children}</div>;
}

/**
 * Customer-facing wording for each state. The visit card on the request, not this badge,
 * is where a confirmed first name appears.
 */
const STATE_LABELS: Record<JobState, { label: string; styles: string }> = {
  PENDING: { label: 'Waiting to be scheduled', styles: 'bg-slate-100 text-slate-700' },
  UNASSIGNED: { label: 'Needs review', styles: 'bg-amber-100 text-amber-800' },
  ASSIGNED: { label: 'Engineer assigned', styles: 'bg-blue-100 text-blue-800' },
  ACCEPTED: { label: 'Visit confirmed', styles: 'bg-blue-100 text-blue-800' },
  IN_PROGRESS: { label: 'Work in progress', styles: 'bg-indigo-100 text-indigo-800' },
  COMPLETED: { label: 'Completed', styles: 'bg-green-100 text-green-800' },
  CANCELLED: { label: 'Cancelled', styles: 'bg-slate-100 text-slate-500' },
};

export function StateBadge({ state }: { state: JobState }) {
  const { label, styles } = STATE_LABELS[state];
  return (
    <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${styles}`}>{label}</span>
  );
}

export function PriorityBadge({ priority }: { priority: string }) {
  const styles =
    {
      EMERGENCY: 'bg-red-100 text-red-800',
      HIGH: 'bg-orange-100 text-orange-800',
      MEDIUM: 'bg-slate-100 text-slate-700',
      LOW: 'bg-slate-100 text-slate-500',
    }[priority] ?? 'bg-slate-100 text-slate-700';

  return (
    <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${styles}`}>
      {priority.charAt(0) + priority.slice(1).toLowerCase()}
    </span>
  );
}
