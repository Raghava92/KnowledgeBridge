import {
  BookQuestionMark20Regular,
  Color20Regular as Palette,
  Options20Regular,
  ShieldLock20Regular as Privacy,
} from '../ui/appIcons';

export const settingsSections = [
  {
    id: 'appearance',
    label: 'Appearance',
    icon: Palette,
    fields: [
      'Current theme',
      'Default theme',
      'Blur effects',
      'Light blur strength',
      'Dark blur strength',
      'Theme & contrast',
      'Higher text contrast',
      'Typography',
      'Font type',
      'Font family',
      'Font size',
      'Font weight',
      'Icon set',
      'Icon size',
      'Icon weight',
      'Element spacing',
      'Custom spacing',
      'Layout & reading',
      'Text spacing',
      'Line height',
      'Letter spacing',
      'Reset appearance',
    ],
  },
  {
    id: 'security',
    label: 'Security',
    icon: Privacy,
    fields: [
      'Overview',
      'Sign-in',
      'Change password',
      'Email code',
      '2FA',
      'Second factor',
      'SMS',
      'Phone',
      'Authenticator app',
      'QR code',
      'Recovery',
      'Recovery email',
      'Passkeys',
      'Add passkey',
      'Hardware key',
      'Backup codes',
      'Workspace rules',
    ],
  },
  {
    id: 'preferences',
    label: 'Preferences',
    icon: Options20Regular,
    fields: [
      'Default mode',
      'Default AI model',
      'Default tone',
      'Default entity search',
      'Reset defaults',
      'Reset personalization',
      'Desktop notifications',
      'Notifications',
      'Send query with',
      'Enter',
      'New line',
      'Next question',
      'Focus question',
      'Ctrl + K',
      'Close dialog',
      'Keyboard navigation',
    ],
  },
  {
    id: 'guide',
    label: 'Guide',
    icon: BookQuestionMark20Regular,
    fields: [
      'Slash commands',
      'Guide',
      'Help',
      'Getting started',
      'Chat',
      'History',
      'Citations',
      'Models',
      'Plugins',
      'Analytics',
      'Knowledge requests',
      'Source reviews',
      'Export',
      'Privacy',
      'Uploads',
    ],
  },
] as const;

export function settingDestination(
  section: (typeof settingsSections)[number]['id'],
  field: string,
): string {
  const params = new URLSearchParams({ section, field });
  if (section === 'security') {
    if (['Sign-in', 'Change password', 'Email code'].includes(field)) params.set('tab', 'signin');
    if (
      [
        '2FA',
        'Second factor',
        'Authenticator app',
        'QR code',
        'Passkeys',
        'Add passkey',
        'Hardware key',
      ].includes(field)
    )
      params.set('tab', '2fa');
    if (['Recovery', 'Recovery email', 'Backup codes', 'SMS', 'Phone'].includes(field))
      params.set('tab', 'recovery');
  }
  return '/settings?' + params;
}
