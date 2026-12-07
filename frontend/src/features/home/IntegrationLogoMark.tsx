import { integrationLogos } from './integrationLogos';

/**
 * The logo of one tool or AI provider on the home page: the official mark where one is available, a monogram tile in
 * the brand colour otherwise, and a neutral outline for generic entries. Decorative: the name is always shown next to
 * it, so it is hidden from assistive technology.
 */
export function IntegrationLogoMark({ name, size = 28 }: { name: string; size?: number }) {
  const logo = integrationLogos[name];
  if (!logo) return null;
  if (logo.kind === 'mark') {
    return (
      <span
        className="integration-logo integration-logo-mark"
        style={{ width: size, height: size, background: logo.color }}
        aria-hidden="true"
      >
        {logo.mark}
      </span>
    );
  }
  return (
    <svg
      className="integration-logo"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      {logo.kind === 'path' ? (
        <path d={logo.d} fill={logo.color} />
      ) : (
        <path
          d={logo.d}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}
