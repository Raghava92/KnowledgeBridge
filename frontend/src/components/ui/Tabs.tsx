import type { ReactNode } from 'react';
import { Button } from './Button';
import { tabIcon } from './tabIcons';

type Tab<T extends string> = { id: T; label: string; icon?: ReactNode };

/**
 * The tab bar used everywhere: a flat bar with an optional icon and one accent line that slides to the chosen tab (the line
 * is moved by app/pivot.ts for every ".pivot-tabs" bar).
 */
export function Tabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string;
  tabs: ReadonlyArray<Tab<T>>;
  value: T;
  onChange: (id: T) => void;
  variant?: 'pill' | 'pivot';
}) {
  return (
    <nav className="pivot-tabs" aria-label={label}>
      {tabs.map((item) => (
        <Button
          key={item.id}
          variant="ghost"
          aria-pressed={value === item.id}
          onClick={() => onChange(item.id)}
        >
          {item.icon ?? tabIcon(item.label)}
          <span>{item.label}</span>
        </Button>
      ))}
    </nav>
  );
}
