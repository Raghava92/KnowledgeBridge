import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ServiceError } from '../../services/errors';
import type { ModelTest, SystemHealth } from '../../services/accessService';
import { Button } from '../../components/primitives';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { useAccessData } from './useAccessData';

const searchHints: Record<string, string> = {
  unreachable:
    'The search service did not answer. In WSL, check that GBrain is running and the group token is valid, then press Check again.',
  unauthorized:
    "The search service rejected this group's token. Re-create the group token in Groups.",
  timeout:
    'The search service answered too slowly. Try again; if it keeps happening restart GBrain.',
};
const failureHints: Record<string, string> = {
  corrupt_file: 'The stored file is damaged. Replace the file from Knowledge.',
  unsafe_file:
    'The file is not what its name says (a program, an archive or a zip bomb) and was not opened. Replace it with the real document.',
  parse_timeout:
    'Reading the file took too long and was stopped. Split the file or convert it to text, then replace it.',
  empty: 'No readable text was found in the file. Scanned images need text first.',
  unsupported: 'This file type cannot be read. Convert it to PDF, DOCX, Markdown or text.',
  index_failed:
    'The search index refused the document. Use Retry in Knowledge, or re-index everything below.',
};
const gapExplanations: Record<string, { label: string; cause: string }> = {
  no_evidence: {
    label: 'Nothing found',
    cause:
      'Search returned nothing for the question. Check that the document is Completed in Knowledge and re-index if search looks empty.',
  },
  model_declined: {
    label: 'Model said "not in the documents"',
    cause:
      'The model found no answer in the retrieved passages. Likely causes: the relevant passage was not retrieved, unrelated test files in the index, or a weak model. Re-index, remove unrelated files or choose a stronger model.',
  },
  quote_mismatch: {
    label: 'Quote did not match',
    cause:
      'The model answered but altered the quoted text, so the answer was refused. A stronger model usually fixes this.',
  },
  unreadable_reply: {
    label: 'Unreadable reply',
    cause:
      'The provider returned something that was not valid JSON. Test the model below; try another model if it keeps happening.',
  },
};
const eventLabels: Record<string, string> = {
  gap: 'No answer',
  rescued: 'Recovered by retry',
  provider_failure: 'Provider failed',
  provider_retry: 'Provider retried',
};
const duration = (seconds: number) =>
  seconds < 3600
    ? Math.max(1, Math.round(seconds / 60)) + ' min'
    : seconds < 172800
      ? Math.round(seconds / 3600) + ' h'
      : Math.round(seconds / 86400) + ' days';
const groupLabel = (row: { group: string; name?: string | undefined }) =>
  row.name && row.name !== row.group ? row.name : row.group === 'kb-all' ? 'Everyone' : row.group;

export function SystemTab({ onNotice }: { onNotice: (message: string) => void }) {
  const { access, me } = useAccessData();
  const health = useQuery<SystemHealth, ServiceError>({
    queryKey: ['access-health', me?.id],
    enabled: Boolean(access),
    refetchInterval: 60_000,
    queryFn: ({ signal }) =>
      access ? access.health(signal) : Promise.reject(new ServiceError('unavailable')),
  });
  const modelTest = useMutation<ModelTest, ServiceError, void>({
    mutationFn: () =>
      access?.testModel ? access.testModel() : Promise.reject(new ServiceError('unavailable')),
  });
  if (!access)
    return <p className="muted">System health needs the full server. It is off in this demo.</p>;
  if (health.isPending) return <LoadingState label="Checking the system…" />;
  if (health.error)
    return (
      <ServiceFailure
        error={health.error}
        onRetry={() => {
          void health.refetch();
        }}
      />
    );
  const data = health.data;

  const problems =
    (data.database ? 0 : 1) +
    (data.secretStorage ? 0 : 1) +
    data.search.filter((row) => !row.ok).length +
    (data.answerModels === 0 ? 1 : 0) +
    ((data.documents.failed ?? 0) > 0 ? 1 : 0);
  const waiting = (data.documents.pending ?? 0) + (data.documents.processing ?? 0);
  const pill = (ok: boolean, good = 'Working', bad = 'Needs attention') => (
    <span className="health-pill" data-state={ok ? 'ok' : 'bad'}>
      {ok ? good : bad}
    </span>
  );

  const diskLow = data.diskFreeGb !== undefined && data.diskFreeGb < 2;
  const searchDown = data.search.filter((row) => !row.ok).length;
  const searchTimes = data.search.flatMap((row) => (row.millis !== undefined ? [row.millis] : []));
  const searchAverage = searchTimes.length
    ? Math.round(searchTimes.reduce((sum, value) => sum + value, 0) / searchTimes.length)
    : null;
  const down = !data.database || (data.search.length > 0 && searchDown === data.search.length);
  const state = problems === 0 && !diskLow ? 'ok' : down ? 'bad' : 'off';
  const headline =
    state === 'ok'
      ? 'Everything is working'
      : down
        ? 'Something is down'
        : problems === 1
          ? '1 thing needs attention'
          : `${Math.max(problems, 1)} things need attention`;
  const services: Array<{
    key: string;
    name: string;
    ok: boolean;
    warn?: boolean;
    detail: string;
  }> = [
    {
      key: 'db',
      name: 'Database',
      ok: data.database,
      detail: data.database
        ? data.databaseMillis !== undefined
          ? data.databaseMillis + ' ms'
          : 'Working'
        : 'Not answering',
    },
    {
      key: 'secret',
      name: 'Secret storage',
      ok: data.secretStorage,
      detail: data.secretStorage ? 'Working' : 'Key missing',
    },
    ...(data.search.length
      ? [
          {
            key: 'search',
            name: 'Search service',
            ok: searchDown === 0,
            detail:
              searchDown === 0
                ? searchAverage !== null
                  ? searchAverage + ' ms'
                  : 'Working'
                : searchDown + ' of ' + data.search.length + ' parts not answering',
          },
        ]
      : []),
    {
      key: 'model',
      name: 'Answer model',
      ok: data.answerModels > 0,
      detail:
        data.answerModels > 0
          ? (data.defaultModel ?? data.answerModels + ' enabled')
          : 'None enabled',
    },
    ...(data.diskFreeGb !== undefined
      ? [
          {
            key: 'disk',
            name: 'Disk space',
            ok: !diskLow,
            warn: diskLow,
            detail: `${data.diskFreeGb} GB free${data.diskTotalGb ? ' of ' + data.diskTotalGb : ''}`,
          },
        ]
      : []),
    ...(data.lockedAccounts !== undefined
      ? [
          {
            key: 'locks',
            name: 'Locked accounts',
            ok: data.lockedAccounts === 0,
            warn: data.lockedAccounts > 0,
            detail: data.lockedAccounts === 0 ? 'None' : String(data.lockedAccounts),
          },
        ]
      : []),
    ...(data.cpuPercent !== undefined
      ? [
          {
            key: 'cpu',
            name: 'Processor',
            ok: data.cpuPercent < 90,
            warn: data.cpuPercent >= 90,
            detail:
              data.cpuPercent +
              '% busy' +
              (data.processors ? ' · ' + data.processors + ' cores' : ''),
          },
        ]
      : []),
    ...(data.memoryUsedMb !== undefined && data.memoryMaxMb !== undefined
      ? [
          {
            key: 'memory',
            name: 'Memory',
            ok: data.memoryUsedMb / Math.max(1, data.memoryMaxMb) <= 0.9,
            detail: `${data.memoryUsedMb} of ${data.memoryMaxMb} MB`,
          },
        ]
      : []),
  ];
  return (
    <div className="health-page sys">
      <header className="sys-verdict" data-state={state}>
        <span className="sys-dot" aria-hidden="true" />
        <div>
          <h2>{headline}</h2>
          <p>
            Checked {new Date(data.checkedAt).toLocaleTimeString()}
            {data.profile ? ` · ${data.profile}` : ''}
            {data.version ? ` · ${data.version}` : ''}
          </p>
        </div>
        <div className="health-header-actions">
          <Button
            variant="ghost"
            onClick={() => {
              void navigator.clipboard
                ?.writeText(JSON.stringify(data, null, 2))
                .then(() => onNotice('Diagnostics copied. They contain no passwords or keys.'));
            }}
          >
            Copy diagnostics
          </Button>
          <Button
            variant="secondary"
            busy={health.isFetching}
            onClick={() => {
              void health.refetch();
            }}
          >
            Check again
          </Button>
        </div>
      </header>
      <ul className="sys-list" aria-label="Services">
        {services.map((service) => (
          <li key={service.key} data-state={service.ok ? 'ok' : service.warn ? 'off' : 'bad'}>
            <span className="sys-dot" aria-hidden="true" />
            <span className="sys-name">{service.name}</span>
            <span className="sys-detail">{service.detail}</span>
          </li>
        ))}
      </ul>

      {problems > 0 && (
        <section className="health-section" aria-labelledby="health-fix">
          <h3 id="health-fix">What to fix</h3>
          <ul className="health-steps">
            {!data.database && (
              <li>
                <strong>Database is down.</strong> Keep the WSL window open and make sure PostgreSQL
                is running (<code>sudo service postgresql start</code>), then press Check again.
              </li>
            )}
            {!data.secretStorage && (
              <li>
                <strong>Secret storage is not available.</strong> The encryption key in the backend
                config is missing, so provider keys and group tokens cannot be read.
              </li>
            )}
            {data.answerModels === 0 && (
              <li>
                <strong>No answer model is enabled.</strong> Open Models, enable one and make it the
                default.
              </li>
            )}
            {data.search
              .filter((row) => !row.ok)
              .map((row) => (
                <li key={row.group}>
                  <strong>
                    The search service is not responding
                    {data.search.length > 1 ? ' (' + groupLabel(row) + ')' : ''}.
                  </strong>{' '}
                  {searchHints[row.code ?? ''] ??
                    'Check that GBrain is running in WSL and press Check again.'}
                </li>
              ))}
            {(data.documents.failed ?? 0) > 0 && (
              <li>
                <strong>{data.documents.failed} document(s) could not be read.</strong> See Document
                processing below.
              </li>
            )}
          </ul>
        </section>
      )}

      {data.answers && (
        <section className="health-section" aria-labelledby="health-answers">
          <h3 id="health-answers">Answers since restart</h3>
          <dl className="health-list">
            <div>
              <dt>Answered by the model</dt>
              <dd>{data.answers.answered}</dd>
            </div>
            <div>
              <dt>Reused from the cache</dt>
              <dd>
                {data.answers.reusedExact + data.answers.reusedSimilar}
                {data.answers.reusedSimilar > 0 ? (
                  <span className="muted"> · {data.answers.reusedSimilar} reworded</span>
                ) : null}
              </dd>
            </div>
            <div>
              <dt>No answer found</dt>
              <dd>
                {data.answers.gaps === 0
                  ? pill(true, 'None')
                  : pill(false, 'None', String(data.answers.gaps))}
              </dd>
            </div>
            <div>
              <dt>Model provider problems</dt>
              <dd>
                {data.answers.providerFailures === 0
                  ? pill(true, 'None')
                  : pill(false, 'None', String(data.answers.providerFailures))}
                {data.answers.providerRetries > 0 ? (
                  <span className="muted"> · {data.answers.providerRetries} retried</span>
                ) : null}
              </dd>
            </div>
          </dl>
          {Object.keys(data.answers.gapReasons).length > 0 && (
            <ul className="health-steps">
              {Object.entries(data.answers.gapReasons).map(([reason, count]) => (
                <li key={reason}>
                  <strong>
                    {gapExplanations[reason]?.label ?? reason} · {count}
                  </strong>{' '}
                  {gapExplanations[reason]?.cause ?? ''}
                </li>
              ))}
            </ul>
          )}
          <div className="health-actions">
            {access.testModel && (
              <Button
                variant="secondary"
                busy={modelTest.isPending}
                onClick={() => modelTest.mutate()}
              >
                Test the answer model
              </Button>
            )}
          </div>
          {modelTest.data && (
            <p role="status" className="health-text">
              {modelTest.data.ok
                ? `The model${modelTest.data.model ? ' ' + modelTest.data.model : ''} answered in ${modelTest.data.millis} ms.`
                : `The model${modelTest.data.model ? ' ' + modelTest.data.model : ''} did not answer (${modelTest.data.error ?? 'unknown error'}) after ${modelTest.data.millis} ms. Check its key, credit and route in Models.`}
            </p>
          )}
          {modelTest.error && <ServiceFailure error={modelTest.error} />}
          {data.answers.recent.length > 0 && (
            <>
              <h4 className="health-subhead">Recent events</h4>
              <ul className="health-events">
                {data.answers.recent.map((event, index) => (
                  <li key={index}>
                    <time dateTime={event.at}>{new Date(event.at).toLocaleTimeString()}</time>
                    <span
                      className="health-pill"
                      data-state={
                        event.kind === 'rescued'
                          ? 'ok'
                          : event.kind === 'provider_retry'
                            ? 'off'
                            : 'bad'
                      }
                    >
                      {eventLabels[event.kind] ?? event.kind}
                    </span>
                    <span className="muted">
                      {event.reason ? (gapExplanations[event.reason]?.label ?? event.reason) : ''}
                      {event.model ? ' · ' + event.model : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {data.requests24h !== undefined && (
        <section className="health-section" aria-labelledby="health-day">
          <h3 id="health-day">Last 24 hours</h3>
          <dl className="health-list">
            <div>
              <dt>Requests</dt>
              <dd>{data.requests24h}</dd>
            </div>
            <div>
              <dt>Failed because a service was down</dt>
              <dd>
                {(data.problems24h ?? 0) === 0
                  ? pill(true, 'None')
                  : pill(false, 'None', String(data.problems24h))}
              </dd>
            </div>
            {data.averageAnswerMillis24h !== undefined && (
              <div>
                <dt>Average AI answer time</dt>
                <dd>
                  {data.averageAnswerMillis24h >= 1000
                    ? (data.averageAnswerMillis24h / 1000).toFixed(1) + ' s'
                    : data.averageAnswerMillis24h + ' ms'}
                </dd>
              </div>
            )}
            {data.failedSignIns24h !== undefined && (
              <div>
                <dt>Failed sign-in attempts</dt>
                <dd>
                  {data.failedSignIns24h === 0 ? (
                    pill(true, 'None')
                  ) : (
                    <span
                      className="health-pill"
                      data-state={data.failedSignIns24h > 20 ? 'bad' : 'off'}
                    >
                      {data.failedSignIns24h}
                    </span>
                  )}
                </dd>
              </div>
            )}
          </dl>
        </section>
      )}

      <section className="health-section" aria-labelledby="health-queue">
        <h3 id="health-queue">Document processing</h3>
        <dl className="health-list">
          <div>
            <dt>Ready for questions</dt>
            <dd>{data.documents.completed ?? 0}</dd>
          </div>
          <div>
            <dt>Waiting or being read</dt>
            <dd>
              {waiting}
              {waiting > 0 ? (
                <span className="muted"> · answers may miss these until they finish</span>
              ) : null}
            </dd>
          </div>
          <div>
            <dt>Failed</dt>
            <dd>
              {(data.documents.failed ?? 0) === 0
                ? pill(true, 'None')
                : pill(false, 'None', String(data.documents.failed))}
            </dd>
          </div>
          {data.duplicatesWaiting !== undefined && (
            <div>
              <dt>Possible duplicates waiting</dt>
              <dd>
                {data.duplicatesWaiting === 0 ? (
                  'None'
                ) : (
                  <Link to="/knowledge?tab=duplicates">{data.duplicatesWaiting} to review</Link>
                )}
              </dd>
            </div>
          )}
        </dl>
        {data.failedDocuments?.length ? (
          <ul className="health-steps">
            {data.failedDocuments.map((item) => (
              <li key={item.id}>
                <strong>{item.title}</strong>{' '}
                {failureHints[item.error ?? ''] ??
                  (item.error
                    ? 'Reason: ' + item.error + '.'
                    : 'Open it in Knowledge and use Retry.')}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {(data.uptimeSeconds !== undefined || data.memoryMaxMb !== undefined) && (
        <section className="health-section" aria-labelledby="health-runtime">
          <h3 id="health-runtime">Backend</h3>
          <dl className="health-list">
            {data.uptimeSeconds !== undefined && (
              <div>
                <dt>Running for</dt>
                <dd>{duration(data.uptimeSeconds)}</dd>
              </div>
            )}
            {data.memoryUsedMb !== undefined && data.memoryMaxMb !== undefined && (
              <div>
                <dt>Memory</dt>
                <dd>
                  {data.memoryUsedMb} of {data.memoryMaxMb} MB
                  {data.memoryUsedMb / Math.max(1, data.memoryMaxMb) > 0.9 ? (
                    <span className="health-pill" data-state="bad">
                      Almost full
                    </span>
                  ) : null}
                </dd>
              </div>
            )}
            {data.threads !== undefined && (
              <div>
                <dt>Active threads</dt>
                <dd>{data.threads}</dd>
              </div>
            )}
            {data.javaVersion && (
              <div>
                <dt>Java</dt>
                <dd>{data.javaVersion}</dd>
              </div>
            )}
          </dl>
        </section>
      )}

      <p className="health-foot">
        Backups and restoring are described in <code>docs/operations.md</code>: run{' '}
        <code>backup.sh</code> in WSL regularly and keep the secrets bundle offline.
      </p>
    </div>
  );
}
