import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Delete20Regular } from '../../components/ui/appIcons';
import { ServiceError } from '../../services/errors';
import type { CacheEntryPage, CacheStats } from '../../services/accessService';
import { Button } from '../../components/primitives';
import { LoadingState } from '../../components/ui/Feedback';
import { Pager } from '../../components/ui/Pager';
import { SearchField } from '../../components/ui/SearchField';
import { Select } from '../../components/ui/Select';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { Switch } from '../../components/ui/Switch';
import { useAccessData } from './useAccessData';

/** 0 hours means the saved answer is kept until knowledge or access changes, or until it is cleared. */
const lifetimes = [1, 6, 24, 72, 168, 720, 0];
const lifetimeLabel = (hours: number) =>
  hours === 0
    ? 'Always'
    : hours < 24
      ? hours + (hours === 1 ? ' hour' : ' hours')
      : hours / 24 + (hours === 24 ? ' day' : ' days');
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2) + ' ' + units[unit];
}

/**
 * Saved answers, top to bottom: the cache switch and lifetime, what is stored and where, then the list of saved answers with
 * its search and page arrows directly above it.
 */
export function CacheCard({ onNotice }: { onNotice: (message: string) => void }) {
  const { access, me } = useAccessData();
  const client = useQueryClient();
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(10);
  const [source, setSource] = useState<{ id: string; title: string } | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setTerm(search.trim());
      setPage(0);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);
  const stats = useQuery<CacheStats, ServiceError>({
    queryKey: ['access-cache', me?.id],
    enabled: Boolean(access),
    queryFn: ({ signal }) =>
      access ? access.cache(signal) : Promise.reject(new ServiceError('unavailable')),
  });
  const listed = useQuery<CacheEntryPage, ServiceError>({
    queryKey: ['access-cache-entries', me?.id, term, page, size],
    enabled: Boolean(access?.cacheEntries),
    refetchOnMount: 'always',
    staleTime: 0,
    queryFn: ({ signal }) =>
      access?.cacheEntries
        ? access.cacheEntries(term, page, size, signal)
        : Promise.reject(new ServiceError('unavailable')),
  });
  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['access-cache'] }),
      client.invalidateQueries({ queryKey: ['access-cache-entries'] }),
    ]);
  };
  const save = useMutation<
    CacheStats,
    ServiceError,
    { enabled?: boolean | undefined; ttlHours?: number | undefined }
  >({
    mutationFn: (change) =>
      access ? access.saveCache(change) : Promise.reject(new ServiceError('unavailable')),
    onSuccess: refresh,
  });
  const clear = useMutation<number, ServiceError, void>({
    mutationFn: () =>
      access ? access.clearCache() : Promise.reject(new ServiceError('unavailable')),
    onSuccess: async (removed) => {
      onNotice(removed + (removed === 1 ? ' cached answer' : ' cached answers') + ' removed.');
      await refresh();
    },
  });
  const removeOne = useMutation<void, ServiceError, string>({
    mutationFn: (key) =>
      access?.removeCacheEntry
        ? access.removeCacheEntry(key)
        : Promise.reject(new ServiceError('unavailable')),
    onSuccess: async () => {
      onNotice('Saved answer removed.');
      await refresh();
    },
  });
  const removeSource = useMutation<number, ServiceError, string>({
    mutationFn: (id) =>
      access?.removeCacheBySource
        ? access.removeCacheBySource(id)
        : Promise.reject(new ServiceError('unavailable')),
    onSuccess: async (removed) => {
      setSource(null);
      onNotice(removed + (removed === 1 ? ' saved answer' : ' saved answers') + ' removed.');
      await refresh();
    },
  });
  if (stats.isPending) return <LoadingState label="Loading cache…" />;
  if (stats.error)
    return (
      <ServiceFailure
        error={stats.error}
        newerServer="The answer cache"
        onRetry={() => {
          void stats.refetch();
        }}
      />
    );
  const data = stats.data;
  const options = [...new Set([...lifetimes, data.ttlHours])].map((hours) => ({
    value: String(hours),
    label: lifetimeLabel(hours),
  }));
  const entries = listed.data?.entries ?? [];
  const known = [
    ...new Map(entries.flatMap((entry) => entry.sources).map((item) => [item.id, item])).values(),
  ];
  const busy = clear.isPending || removeOne.isPending || removeSource.isPending;
  const clearButton = (
    <Button
      variant="secondary"
      className="destructive-action"
      busy={clear.isPending}
      disabled={data.entries === 0 || busy}
      onClick={() => clear.mutate()}
    >
      <Delete20Regular aria-hidden="true" />
      Clear cache
    </Button>
  );
  return (
    <section className="maint maint-cache" aria-labelledby="cache-title">
      <header className="maint-head">
        <h2 id="cache-title">Answer cache</h2>
        {clearButton}
      </header>
      <p className="muted">
        One cache for everyone's questions. An answer is reused only for people who can read all its
        sources. Only administrators see this list.
      </p>
      <div className="maint-settings">
        <div className="setting-row">
          <span className="setting-name">Save answers for reuse</span>
          <Switch
            label="Save answers for reuse"
            checked={data.enabled}
            onChange={(enabled) => save.mutate({ enabled })}
            onHint="Stop saving answers"
            offHint="Save answers for reuse"
          />
        </div>
        <div className="setting-row">
          <span className="setting-name">Keep answers for</span>
          <Select
            compact
            label="Keep answers for"
            value={String(data.ttlHours)}
            options={options}
            disabled={!data.enabled}
            onChange={(value) => save.mutate({ ttlHours: Number(value) })}
          />
        </div>
        <p className="maint-summary">
          <span>
            <strong>{data.entries}</strong> {data.entries === 1 ? 'saved answer' : 'saved answers'}
          </span>
          {data.sizeBytes !== undefined && <span>{formatBytes(data.sizeBytes)}</span>}
          {data.location && <span className="maint-stored">Stored in {data.location}</span>}
        </p>
      </div>
      {save.error && <ServiceFailure error={save.error} />}
      {clear.error && <ServiceFailure error={clear.error} />}
      {removeOne.error && <ServiceFailure error={removeOne.error} />}
      {removeSource.error && <ServiceFailure error={removeSource.error} />}
      {access?.cacheEntries && (
        <div className="maint-saved">
          <div className="maint-bar">
            <SearchField label="Search saved answers" value={search} onChange={setSearch} />
            {access.removeCacheBySource && known.length > 0 && (
              <Select
                compact
                label="Remove answers from knowledge"
                value=""
                options={[
                  { value: '', label: 'Remove by knowledge' },
                  ...known.map((item) => ({ value: item.id, label: item.title })),
                ]}
                onChange={(value) => setSource(known.find((item) => item.id === value) ?? null)}
              />
            )}
            <Pager
              total={listed.data?.total ?? 0}
              page={page}
              size={size}
              onPage={setPage}
              onSize={setSize}
              newer="Newer saved answers"
              older="Older saved answers"
            />
          </div>
          {source && (
            <p className="maint-confirm" role="group" aria-label="Confirm removal">
              <span>
                Remove every saved answer that cites <strong>{source.title}</strong>?
              </span>
              <Button
                variant="danger"
                busy={removeSource.isPending}
                onClick={() => removeSource.mutate(source.id)}
              >
                Remove
              </Button>
              <Button variant="ghost" onClick={() => setSource(null)}>
                Cancel
              </Button>
            </p>
          )}
          {listed.error ? (
            <ServiceFailure
              error={listed.error}
              onRetry={() => {
                void listed.refetch();
              }}
            />
          ) : entries.length === 0 ? (
            <p className="muted maint-empty">
              {listed.isPending
                ? 'Loading…'
                : term
                  ? 'No saved answer matches.'
                  : 'Nothing is saved yet.'}
            </p>
          ) : (
            <ul className="maint-entries" aria-label="Saved answers">
              {entries.map((entry) => (
                <li key={entry.key}>
                  <div className="maint-entry-main">
                    <strong>{entry.question || 'Question not recorded'}</strong>
                    {entry.answer && <span className="maint-entry-answer">{entry.answer}</span>}
                    <span className="maint-entry-meta">
                      {entry.sources.map((item) => (
                        <i key={item.id}>{item.title}</i>
                      ))}
                      <time dateTime={entry.createdAt}>
                        {new Date(entry.createdAt).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </time>
                      <span>{formatBytes(entry.bytes)}</span>
                    </span>
                  </div>
                  <Button
                    iconOnly
                    variant="ghost"
                    className="destructive-action"
                    title="Remove this saved answer"
                    aria-label={`Remove saved answer: ${entry.question || 'not recorded'}`}
                    disabled={busy}
                    onClick={() => removeOne.mutate(entry.key)}
                  >
                    <Delete20Regular aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
