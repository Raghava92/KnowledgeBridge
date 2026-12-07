import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Key20Regular,
  ShieldKeyhole20Regular,
  SignOut20Regular,
  Person20Regular,
} from '../ui/appIcons';
import { useSession } from '../../features/auth/SessionProvider';
import { useServices } from '../../services/ServicesProvider';
import { squarePhoto, useProfile } from '../../app/useProfile';
import { Button } from '../primitives';
import { PageHeader } from '../ui/PageHeader';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || '?';

/** Your profile (photo, name, title), how you sign in, and how to leave. */
export function AccountPage() {
  const { user, signOut, signingOut } = useSession();
  const { session } = useServices();
  const { profile, save, error } = useProfile(user?.id);
  const [name, setName] = useState(profile.name || user?.name || '');
  const [title, setTitle] = useState(profile.title);
  const [photoError, setPhotoError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setName(profile.name || user?.name || '');
    setTitle(profile.title);
  }, [profile.name, profile.title, user?.name]);
  const shownName = profile.name || user?.name || '';
  const changed = name.trim() !== shownName || title.trim() !== profile.title;
  async function choose(file: File | undefined) {
    if (!file) return;
    try {
      setPhotoError('');
      save({ ...profile, photo: await squarePhoto(file) });
    } catch (failure) {
      setPhotoError(failure instanceof Error ? failure.message : 'That picture could not be used.');
    }
  }
  return (
    <div className="page-stack account-page">
      <PageHeader title="Account" />

      <section className="account-card profile-card" aria-label="Profile">
        <form
          className="profile-fields"
          onSubmit={(event) => {
            event.preventDefault();
            save({
              ...profile,
              name: name.trim() === user?.name ? '' : name.trim(),
              title: title.trim(),
            });
          }}
        >
          <label className="form-field">
            Name
            <input
              value={name}
              maxLength={80}
              onChange={(event) => setName(event.target.value)}
              autoComplete="name"
            />
          </label>
          <label className="form-field">
            Job title
            <input
              value={title}
              maxLength={80}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Optional"
            />
          </label>
          <div className="profile-actions">
            <Button type="submit" disabled={!changed || !name.trim()}>
              Save
            </Button>
            <span className="muted">Saved on this device.</span>
          </div>
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
        </form>
        <div className="profile-photo">
          <span className="account-avatar profile-avatar" aria-hidden="true">
            {profile.photo ? (
              <img src={profile.photo} alt="" />
            ) : user ? (
              initials(shownName)
            ) : (
              <Person20Regular />
            )}
          </span>
          <div className="profile-photo-actions">
            <input
              ref={picker}
              className="sr-only"
              type="file"
              accept="image/*"
              aria-label="Choose a profile picture"
              onChange={(event) => {
                void choose(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
            <Button variant="secondary" onClick={() => picker.current?.click()}>
              {profile.photo ? 'Change photo' : 'Add photo'}
            </Button>
            {profile.photo && (
              <Button variant="ghost" onClick={() => save({ ...profile, photo: '' })}>
                Remove
              </Button>
            )}
          </div>
          {photoError && (
            <p className="field-error" role="alert">
              {photoError}
            </p>
          )}
        </div>
      </section>

      <section className="account-card" aria-labelledby="account-signin-heading">
        <h2 id="account-signin-heading">Sign-in</h2>
        {session.changePassword && (
          <div className="account-row">
            <span className="account-icon" aria-hidden="true">
              <Key20Regular />
            </span>
            <div>
              <strong>Password</strong>
              <small>Change it in Security settings. You will be signed out everywhere.</small>
            </div>
            <Link className="button button-secondary" to="/settings?section=security">
              Change password
            </Link>
          </div>
        )}
        <div className="account-row">
          <span className="account-icon" aria-hidden="true">
            <ShieldKeyhole20Regular />
          </span>
          <div>
            <strong>Security</strong>
            <small>Authenticator, passkeys, recovery email and backup codes.</small>
          </div>
          <Link className="button button-secondary" to="/settings?section=security">
            Open security settings
          </Link>
        </div>
      </section>

      <section className="account-card" aria-labelledby="account-session-heading">
        <h2 id="account-session-heading">This device</h2>
        <div className="account-row">
          <span className="account-icon" aria-hidden="true">
            <SignOut20Regular />
          </span>
          <div>
            <strong>Sign out</strong>
            <small>End your session on this device.</small>
          </div>
          <Button
            className="sign-out-action"
            variant="secondary"
            busy={signingOut}
            onClick={() => signOut()}
          >
            Sign out
          </Button>
        </div>
      </section>
    </div>
  );
}
