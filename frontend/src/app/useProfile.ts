import { useCallback, useEffect, useState } from 'react';

export type Profile = { name: string; title: string; photo: string };
const empty: Profile = { name: '', title: '', photo: '' };
const keyFor = (userId: string) => 'kb.profile.' + userId;
const EVENT = 'kb-profile-changed';

function read(userId: string | undefined): Profile {
  if (!userId) return empty;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(keyFor(userId)) ?? 'null');
    if (parsed && typeof parsed === 'object') {
      const value = parsed as Partial<Profile>;
      return {
        name: typeof value.name === 'string' ? value.name.slice(0, 80) : '',
        title: typeof value.title === 'string' ? value.title.slice(0, 80) : '',
        photo:
          typeof value.photo === 'string' && value.photo.startsWith('data:image/')
            ? value.photo
            : '',
      };
    }
  } catch {
    /* unreadable storage: no profile */
  }
  return empty;
}

/** A person's own display name, job title and photo. Kept on this device (the server does not store profiles yet). */
export function useProfile(userId: string | undefined) {
  const [profile, setProfile] = useState<Profile>(() => read(userId));
  const [error, setError] = useState('');
  useEffect(() => {
    setProfile(read(userId));
    const refresh = () => setProfile(read(userId));
    window.addEventListener(EVENT, refresh);
    return () => window.removeEventListener(EVENT, refresh);
  }, [userId]);
  const save = useCallback(
    (next: Profile) => {
      if (!userId) return;
      try {
        localStorage.setItem(keyFor(userId), JSON.stringify(next));
        setError('');
        window.dispatchEvent(new Event(EVENT));
      } catch {
        setError('This browser could not save the profile.');
      }
    },
    [userId],
  );
  return { profile, save, error };
}

/** Scales a chosen picture to a 256 px square (centre crop) so it stays small enough to keep. */
export async function squarePhoto(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file.');
  if (file.size > 8 * 1024 * 1024) throw new Error('Choose a picture under 8 MB.');
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot resize pictures.');
  context.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    256,
    256,
  );
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.86);
}
