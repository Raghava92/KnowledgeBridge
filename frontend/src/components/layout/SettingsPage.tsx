import { LoadingState } from '../ui/Feedback';
import { Select } from '../ui/Select';
import { useEffect, useRef, useState, lazy, Suspense } from 'react';
import { settingDestination, settingsSections as categories } from './settingsSections';
import { Navigate, useSearchParams } from 'react-router-dom';
import { useTheme } from '../../app/ThemeProvider';
import { AppearanceSettings } from './AppearanceSettings';
import { CommandReference } from './CommandReference';
import { PageHeader } from '../ui/PageHeader';
import { SearchField } from '../ui/SearchField';
import { matchesSearch, searchWords } from '../../domain/search';

import { Button } from '../primitives';
import { PersonalizationSettings } from './PersonalizationSettings';

const KnowledgeGuide = lazy(() =>
  import('../../features/help/KnowledgeGuide').then((module) => ({
    default: module.KnowledgeGuide,
  })),
);
const SecuritySettings = lazy(() =>
  import('../../features/security/SecuritySettings').then((module) => ({
    default: module.SecuritySettings,
  })),
);
export function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const content = useRef<HTMLDivElement>(null);
  const focusContent = useRef(false);
  const requested = params.get('section');
  const requestedField = params.get('field');
  const category =
    categories.find(
      (entry) =>
        entry.id ===
        (requested === 'shortcuts' || requested === 'personalization'
          ? 'preferences'
          : requested === 'commands'
            ? 'guide'
            : requested),
    )?.id ?? 'appearance';
  const { sendKey, setSendKey, error } = useTheme();
  const [compactRail, setCompactRail] = useState(
    () => window.matchMedia('(max-width: 600px)').matches,
  );
  const words = searchWords(search);
  const matches = categories.filter((entry) =>
    matchesSearch(`${entry.label} ${entry.fields.join(' ')}`, search),
  );
  useEffect(() => {
    if (!requestedField || !content.current || words.length > 0) return;
    const region = content.current;
    const name = requestedField.toLowerCase();
    function focusResult() {
      const match = [
        ...region.querySelectorAll<HTMLElement>(
          '[data-setting], label, [aria-label], h2, h3, button, summary',
        ),
      ].find((element) => {
        const label =
          element.dataset.setting ?? element.getAttribute('aria-label') ?? element.textContent;
        return label?.trim().toLowerCase() === name && element.getClientRects().length > 0;
      });
      if (!match) return false;
      const control = match.querySelector<HTMLElement>('summary, button, input, select') ?? match;
      if (control.tabIndex < 0) control.tabIndex = -1;
      control.focus({ preventScroll: true });
      control.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      return true;
    }
    const observer = new MutationObserver(() => {
      if (focusResult()) observer.disconnect();
    });
    // Route navigation first focuses the page container. Move to the named setting after that.
    const frame = window.requestAnimationFrame(() => {
      if (focusResult()) return;
      region.focus({ preventScroll: true });
      observer.observe(region, { childList: true, subtree: true });
    });
    const timer = window.setTimeout(() => observer.disconnect(), 3000);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [category, requestedField, words.length, params]);
  function openCategory(id: (typeof categories)[number]['id']) {
    if (category === id && !words.length) {
      content.current?.focus({ preventScroll: true });
      return;
    }
    focusContent.current = true;
    setSearch('');
    setParams({ section: id });
  }
  useEffect(() => {
    if (!focusContent.current) return;
    // The page scrolls as a whole, so a new category starts at the top of the page.
    const page = content.current?.closest('main');
    if (page) page.scrollTop = 0;
    content.current?.focus({ preventScroll: true });
    focusContent.current = false;
  }, [category, search]);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 600px)');
    const change = (event: MediaQueryListEvent) => setCompactRail(event.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  // Keep previous bookmarked model settings links behind the new route's ADMIN guard.
  if (params.get('section') === 'models') return <Navigate to="/models" replace />;
  const sendLabel = sendKey === 'enter' ? 'Enter' : 'Ctrl + Enter';
  const lineLabel = sendKey === 'enter' ? 'Ctrl + Enter' : 'Enter';
  const shortcutGroups: ReadonlyArray<{
    title: string;
    keys: ReadonlyArray<readonly [string, string]>;
  }> = [
    {
      title: 'Anywhere',
      keys: [
        ['Search everything', 'Ctrl + Shift + K'],
        ['Close a dialog, menu or panel', 'Escape'],
        ['Next / previous control', 'Tab / Shift + Tab'],
      ],
    },
    {
      title: 'Chat',
      keys: [
        ['Send question', sendLabel],
        ['New line', lineLabel],
        ['New question at the cursor', 'Shift + Enter'],
        ['Focus the question box', 'Ctrl + K'],
        ['Open Query settings', 'Ctrl + Q'],
        ['Add sources (at the start of a word)', '@'],
        ['Slash commands (in an empty box)', '/'],
      ],
    },
    {
      title: 'Menus and lists',
      keys: [
        ['Move between options', 'Arrow keys'],
        ['First / last option', 'Home / End'],
        ['Choose', 'Enter or Space'],
      ],
    },
    {
      title: 'Notes',
      keys: [
        ['Bold / italic / underline', 'Ctrl + B / I / U'],
        ['Undo / redo', 'Ctrl + Z / Ctrl + Y'],
        ['Open a link', 'Ctrl + click'],
      ],
    },
  ];
  const shortcutsSection = (
    <section className="appearance-settings" aria-labelledby="shortcuts-heading">
      <div className="settings-section-heading">
        <h2 id="shortcuts-heading">Shortcuts</h2>
        <Button variant="ghost" onClick={() => setSendKey('enter')}>
          Reset shortcut
        </Button>
      </div>
      <label className="setting-row" htmlFor="send-key">
        <span>Send query with</span>
        <Select
          id="send-key"
          label="Send query with"
          value={sendKey}
          onChange={(value) => {
            if (value === 'enter' || value === 'ctrl-enter') setSendKey(value);
          }}
          options={[
            { value: 'enter', label: 'Enter (default)' },
            { value: 'ctrl-enter', label: 'Ctrl + Enter' },
          ]}
        />
      </label>
      {shortcutGroups.map((group) => (
        <div key={group.title} className="shortcut-group">
          <h3>{group.title}</h3>
          <dl className="settings-information">
            {group.keys.map(([action, keys]) => (
              <div key={action}>
                <dt>{action}</dt>
                <dd>
                  <kbd>{keys}</kbd>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
      <p className="muted setting-help">
        On a Mac, use Command instead of Ctrl, except Ctrl + Q, which uses the Control key because
        the browser keeps Command + Q for quitting.
      </p>
    </section>
  );
  return (
    <div className="page-stack settings-page">
      <PageHeader title="Settings" />
      <div className="settings-layout">
        <div className="settings-navigation">
          <SearchField label="Search settings" value={search} onChange={setSearch} />
          <nav className="settings-categories pivot-tabs" aria-label="Settings categories">
            {categories.map(({ id, label, icon: Icon }) => (
              <Button
                key={id}
                variant="ghost"
                aria-label={label}
                title={compactRail ? label : undefined}
                aria-current={!words.length && category === id ? 'page' : undefined}
                aria-controls="settings-content"
                onClick={() => openCategory(id)}
              >
                <Icon aria-hidden="true" />
                <span>{label}</span>
              </Button>
            ))}
          </nav>
        </div>
        <div
          ref={content}
          key={category}
          id="settings-content"
          className="settings-content"
          role="region"
          aria-label="Settings options"
          tabIndex={0}
        >
          {words.length > 0 ? (
            <section className="settings-search-results" aria-labelledby="setting-results-heading">
              <h2 id="setting-results-heading">Search results</h2>
              <p className="muted" role="status">
                {matches.length
                  ? `${matches.length} matching ${matches.length === 1 ? 'category' : 'categories'}`
                  : 'No settings match. Try theme, font, model or shortcuts.'}
              </p>
              {matches.map((entry) => {
                const Icon = entry.icon;
                const fields = entry.fields.filter((field) =>
                  words.some((word) => matchesSearch(field, word)),
                );
                return (
                  <Button
                    key={entry.id}
                    variant="ghost"
                    className="settings-search-result"
                    onClick={() => {
                      const field =
                        fields.find((item) => item.toLowerCase() === search.trim().toLowerCase()) ??
                        fields[0];
                      if (!field) {
                        openCategory(entry.id);
                        return;
                      }
                      setSearch('');
                      setParams(
                        new URLSearchParams(settingDestination(entry.id, field).split('?')[1]),
                      );
                    }}
                  >
                    <Icon aria-hidden="true" />
                    <span>
                      <strong>{entry.label}</strong>
                      <small>{fields.join(' · ') || entry.label}</small>
                    </span>
                  </Button>
                );
              })}
            </section>
          ) : (
            <>
              {category === 'appearance' && <AppearanceSettings />}
              {category === 'preferences' && (
                <div className="preferences-grid">
                  <PersonalizationSettings />
                  {shortcutsSection}
                </div>
              )}
              {category === 'security' && (
                <Suspense fallback={<LoadingState label="Opening security settings…" />}>
                  <SecuritySettings />
                </Suspense>
              )}
              {category === 'guide' && (
                <>
                  <Suspense fallback={<LoadingState label="Opening the guide…" />}>
                    <KnowledgeGuide />
                  </Suspense>
                  <CommandReference />
                </>
              )}
            </>
          )}
        </div>
      </div>
      {error && (
        <p role="status" className="field-error setting-persistence-error">
          {error}
        </p>
      )}
    </div>
  );
}
