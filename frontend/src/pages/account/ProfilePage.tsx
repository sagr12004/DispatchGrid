import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { accountApi } from '../../api/account.ts';
import { ApiError } from '../../api/client.ts';
import { useAuth } from '../../auth/AuthContext.tsx';
import { Alert, Button, Card, Field, Input } from '../../components/ui.tsx';

export function ProfilePage() {
  const { user, applyUser, signOut } = useAuth();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [changing, setChanging] = useState(false);

  if (!user) return null;

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    setProfileError(null);
    setProfileMessage(null);
    setSaving(true);
    try {
      const result = await accountApi.updateProfile({
        fullName: fullName.trim(),
        phone: phone.trim() || null,
      });
      applyUser(result.user);
      setProfileMessage('Saved.');
    } catch (caught) {
      setProfileError(caught instanceof ApiError ? caught.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  }

  async function savePassword(event: FormEvent) {
    event.preventDefault();
    setPasswordError(null);
    setChanging(true);
    try {
      await accountApi.changePassword({ currentPassword, newPassword });
      await signOut();
      navigate('/signin');
    } catch (caught) {
      setPasswordError(caught instanceof ApiError ? caught.message : 'Could not change password.');
      setChanging(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-3xl tracking-tight text-slate-900">My profile</h1>
        <p className="text-sm text-slate-600">Your name and phone as the rest of the company sees them.</p>
      </div>

      <Card>
        <form className="space-y-4" onSubmit={saveProfile}>
          {profileError && <Alert>{profileError}</Alert>}
          {profileMessage && <Alert tone="info">{profileMessage}</Alert>}
          <Field label="Full name">
            <Input value={fullName} onChange={(event) => setFullName(event.target.value)} required />
          </Field>
          <Field label="Email" hint="Used to sign in. It cannot be changed here.">
            <Input value={user.email} disabled />
          </Field>
          <Field label="Phone" hint="Optional. Customers use this so an engineer can call on the way.">
            <Input value={phone} onChange={(event) => setPhone(event.target.value)} />
          </Field>
          <Button disabled={saving || fullName.trim().length < 2}>
            {saving ? 'Saving…' : 'Save profile'}
          </Button>
        </form>
      </Card>

      <Card>
        <form className="space-y-4" onSubmit={savePassword}>
          <h2 className="font-medium text-slate-900">Change password</h2>
          <p className="text-sm text-slate-600">
            Other devices are signed out when this succeeds. You will need to sign in again here.
          </p>
          {passwordError && <Alert>{passwordError}</Alert>}
          <Field label="Current password">
            <Input
              type="password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              required
            />
          </Field>
          <Field label="New password" hint="At least 12 characters.">
            <Input
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              required
              minLength={12}
            />
          </Field>
          <Button disabled={changing || newPassword.length < 12}>
            {changing ? 'Updating…' : 'Update password'}
          </Button>
        </form>
      </Card>
    </div>
  );
}
