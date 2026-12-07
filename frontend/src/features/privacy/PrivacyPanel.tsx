import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { saveText } from '../../components/ui/download';
import {
  ArrowDownload20Regular,
  Delete20Regular,
  Person20Regular,
} from '../../components/ui/appIcons';
import { eraseSummary } from '../../domain/privacy';
import type { PolicyModel, PolicyPerson } from '../../domain/privacy';
import { matchesSearch } from '../../domain/search';
import { ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import { Tabs } from '../../components/primitives';
import { ConfirmRow } from '../../components/ui/ConfirmRow';
import { LoadingState } from '../../components/ui/Feedback';
import { OverflowMenu } from '../../components/ui/OverflowMenu';
import { SearchField } from '../../components/ui/SearchField';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { Surface } from '../../components/ui/Surface';
import { Switch } from '../../components/ui/Switch';
import { TabGuide } from '../../components/ui/TabGuide';
import { knowledgeGuides } from '../knowledge/knowledgeGuides';
import { SensitivityBrowser } from './SensitivityBrowser';
import '../auth/security.css';

type Section = 'sensitivity' | 'models' | 'people';
const sections: ReadonlyArray<{ id: Section; label: string }> = [
  { id: 'sensitivity', label: 'Sensitivity' },
  { id: 'models', label: 'Models' },
  { id: 'people', label: 'People' },
];

/** The Privacy tab of Company knowledge: sensitivity labels, which models may read what, and personal data requests. */
export function PrivacyPanel() {
  const { privacy } = useServices();
  const [section, setSection] = useState<Section>('sensitivity');
  if (!privacy)
    return (
      <ServiceFailure
        error={new ServiceError('unavailable', 'Privacy tools need a connected backend.')}
      />
    );
  return (
    <div className="page-stack privacy-page">
      <Tabs label="Privacy sections" tabs={sections} value={section} onChange={setSection} />
      <TabGuide key={section} guide={knowledgeGuides[section]} />
      {section === 'sensitivity' && <SensitivityBrowser />}
      {section === 'models' && <Models />}
      {section === 'people' && <People />}
    </div>
  );
}

function Models() {
  const { privacy } = useServices();
  const { user } = useSession();
  const client = useQueryClient();
  const [filter, setFilter] = useState('');
  const key = ['policy-models', user?.id];
  const query = useQuery<PolicyModel[], ServiceError>({
    queryKey: key,
    enabled: Boolean(privacy),
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: ({ signal }) =>
      privacy ? privacy.models(signal) : Promise.reject(new ServiceError('unavailable')),
  });
  const change = useMutation<void, ServiceError, { id: string; value: boolean }>({
    mutationFn: ({ id, value }) =>
      privacy ? privacy.setModel(id, value) : Promise.reject(new ServiceError('unavailable')),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: key });
    },
  });
  const models = query.data ?? [];
  const shown = models.filter((model) =>
    matchesSearch(
      model.name + ' ' + (model.hosting === 'local' ? 'self-hosted' : 'external'),
      filter.trim(),
    ),
  );
  return (
    <>
      {models.length > 0 && (
        <div className="knowledge-filters page-search">
          <SearchField
            label="Search models"
            placeholder="Search models by name or hosting"
            value={filter}
            onChange={setFilter}
          />
        </div>
      )}
      <Surface className="management-panel">
        {change.error && <ServiceFailure error={change.error} />}
        {query.isPending ? (
          <LoadingState label="Loading models…" />
        ) : query.error ? (
          <ServiceFailure
            error={query.error}
            onRetry={() => {
              void query.refetch();
            }}
          />
        ) : models.length === 0 ? (
          <p className="muted">No models are set up.</p>
        ) : shown.length === 0 ? (
          <p className="muted">No models match.</p>
        ) : (
          shown.map((model) => (
            <div className="sec-row" key={model.id}>
              <div className="sec-text">
                <strong>{model.name}</strong>
                <small>{model.hosting === 'local' ? 'Self-hosted' : 'External provider'}</small>
              </div>
              <div className="sec-control">
                {model.hosting === 'api' ? (
                  <Switch
                    label="Zero data retention"
                    checked={model.zeroRetention}
                    disabled={change.isPending}
                    onChange={(value) => change.mutate({ id: model.id, value })}
                  />
                ) : (
                  <span className="muted">Runs on your servers</span>
                )}
                <ModelAccess model={model} />
              </div>
            </div>
          ))
        )}
      </Surface>
    </>
  );
}

/**
 * One word for what the model may read, beside its switch: Unrestricted (self-hosted), Allowed (an external provider that
 * keeps nothing, so Confidential knowledge may go to it) or Restricted (Public and Internal only). Restricted knowledge
 * never leaves your servers, whatever the switch says.
 */
function ModelAccess({ model }: { model: PolicyModel }) {
  const [word, tone, detail] =
    model.hosting === 'local'
      ? ['Unrestricted', 'good', 'Reads all knowledge.']
      : model.zeroRetention
        ? ['Allowed', 'good', 'Reads Public, Internal and Confidential knowledge.']
        : ['Restricted', 'warn', 'Reads Public and Internal knowledge only.'];
  return (
    <span
      className="sensitivity-chip model-access"
      data-tone={tone}
      title={detail}
      aria-label={word + '. ' + detail}
      role="status"
    >
      {word}
    </span>
  );
}

/**
 * Personal data requests: everyone in one searchable list. Each person's actions menu exports their data or erases it; erasing
 * asks for the email address first.
 */
function People() {
  const { privacy } = useServices();
  const { user } = useSession();
  const client = useQueryClient();
  const [filter, setFilter] = useState('');
  const [erasing, setErasing] = useState<PolicyPerson | null>(null);
  const [notice, setNotice] = useState('');
  const query = useQuery<PolicyPerson[], ServiceError>({
    queryKey: ['policy-people', user?.id],
    enabled: Boolean(privacy),
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: ({ signal }) =>
      privacy ? privacy.people(signal) : Promise.reject(new ServiceError('unavailable')),
  });
  const download = useMutation<void, ServiceError, PolicyPerson>({
    mutationFn: async (person) => {
      if (!privacy) throw new ServiceError('unavailable');
      const slug =
        person.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || String(person.id);
      saveText(
        `personal-data-${slug}.json`,
        await privacy.exportPerson(person.id),
        'application/json',
      );
    },
    onSuccess: (_, person) => setNotice('Export of ' + person.name + ' saved.'),
  });
  const erase = useMutation<Record<string, number>, ServiceError, PolicyPerson>({
    mutationFn: (person) =>
      privacy
        ? privacy.erasePerson(person.id, person.email)
        : Promise.reject(new ServiceError('unavailable')),
    onSuccess: async (deleted) => {
      setErasing(null);
      setNotice(`Erased: ${eraseSummary(deleted)}.`);
      await client.invalidateQueries({ queryKey: ['policy-people'] });
    },
  });
  const people = query.data ?? [];
  const shown = people.filter((person) =>
    matchesSearch(person.name + ' ' + person.email, filter.trim()),
  );
  const busy = download.isPending || erase.isPending;
  return (
    <>
      {people.length > 0 && (
        <div className="knowledge-filters page-search">
          <SearchField
            label="Search people"
            placeholder="Search people by name or email"
            value={filter}
            onChange={setFilter}
          />
        </div>
      )}
      <Surface className="management-panel">
        {notice && (
          <p role="status" className="sec-status">
            {notice}
          </p>
        )}
        {(download.error || erase.error) && (
          <ServiceFailure error={(download.error ?? erase.error) as ServiceError} />
        )}
        {erasing && (
          <ConfirmRow
            message={`Erase the data of ${erasing.name}? This cannot be undone. Type the email address to confirm.`}
            confirmLabel="Erase data"
            requireWord={erasing.email}
            busy={erase.isPending}
            onConfirm={() => erase.mutate(erasing)}
            onCancel={() => setErasing(null)}
          />
        )}
        {query.isPending ? (
          <LoadingState label="Loading people…" />
        ) : query.error ? (
          <ServiceFailure
            error={query.error}
            onRetry={() => {
              void query.refetch();
            }}
          />
        ) : people.length === 0 ? (
          <p className="muted">No one has an account yet.</p>
        ) : shown.length === 0 ? (
          <p className="muted">No one matches.</p>
        ) : (
          shown.map((person) => (
            <div className="sec-row" key={person.id}>
              <span className="sec-icon" aria-hidden="true">
                <Person20Regular />
              </span>
              <div className="sec-text">
                <strong>{person.name}</strong>
                <small>{person.email}</small>
              </div>
              <div className="sec-control">
                <OverflowMenu
                  variant="ghost"
                  label={'Actions for ' + person.name}
                  disabled={busy}
                  items={[
                    {
                      label: 'Export data',
                      icon: <ArrowDownload20Regular aria-hidden="true" />,
                      onSelect: () => {
                        setNotice('');
                        download.mutate(person);
                      },
                    },
                    {
                      label: 'Erase data…',
                      icon: <Delete20Regular aria-hidden="true" />,
                      danger: true,
                      onSelect: () => {
                        setNotice('');
                        erase.reset();
                        setErasing(person);
                      },
                    },
                  ]}
                />
              </div>
            </div>
          ))
        )}
      </Surface>
    </>
  );
}
