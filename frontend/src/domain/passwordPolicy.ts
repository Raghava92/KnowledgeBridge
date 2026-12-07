/** The rules for a NEW password, mirrored from the server (which has the final say). Signing in accepts any existing password. */
export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 75;
export const PASSWORD_SYMBOLS = '!@#$%^&*()-_=+[]{};:,.?/~';
export const PASSWORD_HINT =
  'Use 12 to 75 characters with a lower-case letter, an upper-case letter, a number and a symbol ( ' +
  PASSWORD_SYMBOLS.split('').join(' ') +
  ' ). No spaces or quotes.';

/** A short message for the first rule the password breaks, or null when it passes. */
export function passwordProblem(value: string): string | null {
  if (value.length < PASSWORD_MIN) return 'Use at least ' + PASSWORD_MIN + ' characters.';
  if (value.length > PASSWORD_MAX) return 'Use ' + PASSWORD_MAX + ' characters or fewer.';
  for (const char of value) {
    if (!/[A-Za-z0-9]/.test(char) && !PASSWORD_SYMBOLS.includes(char))
      return (
        'Use only letters, numbers and these symbols: ' +
        PASSWORD_SYMBOLS +
        ' (no spaces or quotes).'
      );
  }
  if (!/[a-z]/.test(value)) return 'Add a lower-case letter.';
  if (!/[A-Z]/.test(value)) return 'Add an upper-case letter.';
  if (!/[0-9]/.test(value)) return 'Add a number.';
  if (!new RegExp('[' + PASSWORD_SYMBOLS.replace(/[\]\\^-]/g, '\\$&') + ']').test(value))
    return 'Add a symbol, for example ! or #.';
  return null;
}
