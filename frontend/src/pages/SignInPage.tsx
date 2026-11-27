import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ApiError, authApi } from '../api/client.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { homeFor } from '../auth/home.ts';
import { Alert, Button, Card, Field, Input } from '../components/ui.tsx';

export function SignInPage({ mode }: { mode: 'signin' | 'register' }) {
  const { user, signIn } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={homeFor(user.role)} replace />;

  const registering = mode === 'register';

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    setBusy(true);

    try {
      if (registering) {
        await authApi.register({ email, password, fullName, phone: phone || undefined });
      }
      const signedIn = await signIn(email, password);
      navigate(homeFor(signedIn.role));
    } catch (caught) {
      if (caught instanceof ApiError) {
        setError(caught.message);
        setFieldErrors(
          Object.fromEntries((caught.details ?? []).map((d) => [d.field, d.message])),
        );
      } else {
        setError('Could not reach the server. Is the API running?');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#f3f6fb]">
      <div className="pointer-events-none absolute -left-24 top-0 h-72 w-72 rounded-full bg-brand-100 blur-3xl" />
      <div className="pointer-events-none absolute right-0 top-24 h-64 w-64 rounded-full bg-sky-100 blur-3xl" />
      <div className="relative mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
      <h1 className="font-display mb-2 text-4xl tracking-tight text-slate-900">DispatchGrid</h1>
      <p className="mb-8 text-sm leading-relaxed text-slate-600">
        Electrical, plumbing and air conditioning help, booked in a couple of minutes.
      </p>

      <Card>
        <h2 className="mb-4 text-lg font-medium text-slate-900">
          {registering ? 'Create your account' : 'Sign in'}
        </h2>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && <Alert>{error}</Alert>}

          {registering && (
            <>
              <Field label="Your name" error={fieldErrors.fullName}>
                <Input value={fullName} onChange={(e) => setFullName(e.target.value)} required />
              </Field>
              <Field
                label="Phone number"
                hint="Optional. Used for WhatsApp and text updates about your visit."
                error={fieldErrors.phone}
              >
                <Input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                />
              </Field>
            </>
          )}

          <Field label="Email" error={fieldErrors.email}>
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
            />
          </Field>

          <Field
            label="Password"
            hint={registering ? 'At least 12 characters. Length matters more than symbols.' : undefined}
            error={fieldErrors.password}
          >
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete={registering ? 'new-password' : 'current-password'}
            />
          </Field>

          <Button type="submit" disabled={busy} className="w-full">
            {busy ? 'Please wait…' : registering ? 'Create account' : 'Sign in'}
          </Button>
        </form>

        <p className="mt-4 text-sm text-slate-600">
          {registering ? 'Already have an account? ' : 'New here? '}
          <Link
            to={registering ? '/signin' : '/register'}
            className="font-medium text-brand-600 hover:underline"
          >
            {registering ? 'Sign in' : 'Create an account'}
          </Link>
        </p>
      </Card>

      {!registering && (
        <Card className="mt-4 text-xs text-slate-600">
          <p className="font-medium text-slate-700">Demo accounts</p>
          <p className="mt-1">Password for all of them: DispatchDemo2026</p>
          <ul className="mt-2 space-y-1">
            <li>Admin, sees every request and assigns the engineer — admin@dispatchgrid.local</li>
            <li>Engineer, sees the jobs given to them — anita.desai@dispatchgrid.local</li>
            <li>Customer, sees their own visits and the live map — asha.rao@dispatchgrid.local</li>
          </ul>
          <p className="mt-2">Anyone else can create a customer account with the link above.</p>
        </Card>
      )}
      </div>
    </div>
  );
}
