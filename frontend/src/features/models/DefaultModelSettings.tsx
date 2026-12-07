import { useEffect, useMemo, useState, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import type { DefaultModelPolicy, ManagedModel } from '../../services/modelAdminService';
import type { UsageReport } from '../../domain/usage';
import { formatCost } from '../../domain/usage';
import { ServiceError } from '../../services/errors';
import { Select } from '../../components/ui/Select';
import { Button } from '../../components/primitives';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import {
  readDefaultModelView,
  writeDefaultModelView,
  defaultModelViewSchema,
} from './defaultModelView';
import { observedCandidates } from './observedCandidates';
export function DefaultModelSettings({
  models,
  freeOnly = false,
}: {
  models: ManagedModel[];
  freeOnly?: boolean;
}) {
  const { modelAdmin, usage } = useServices();
  const { user } = useSession();
  const client = useQueryClient();
  const [initialView] = useState(() => readDefaultModelView(user?.id ?? ''));
  const viewChosen = useRef(Boolean(initialView.view));
  const [viewError, setViewError] = useState(initialView.error);
  const [category, setCategory] = useState<'manual' | 'fastest' | 'cheapest'>(
    initialView.view?.category ?? 'manual',
  );
  const [days, setDays] = useState(initialView.view?.days ?? 30);
  const [selected, setSelected] = useState('');
  const [notice, setNotice] = useState('');
  const policy = useQuery<DefaultModelPolicy, ServiceError>({
    queryKey: ['default-model-policy', user?.id],
    queryFn: ({ signal }) =>
      modelAdmin?.getDefaultPolicy
        ? modelAdmin.getDefaultPolicy(signal)
        : Promise.reject(new ServiceError('unavailable')),
    enabled: Boolean(modelAdmin?.getDefaultPolicy),
  });
  const viewActor = useRef(user?.id);
  useEffect(() => {
    if (viewActor.current !== user?.id) {
      viewActor.current = user?.id;
      const saved = readDefaultModelView(user?.id ?? '');
      viewChosen.current = Boolean(saved.view);
      setCategory(saved.view?.category ?? 'manual');
      setDays(saved.view?.days ?? 30);
      setSelected('');
      setViewError(saved.error);
    }
  }, [user?.id]);
  useEffect(() => {
    if (policy.data) {
      setSelected(policy.data.modelId ?? '');
      if (!viewChosen.current) {
        const parsed = defaultModelViewSchema.safeParse({
          category: policy.data.selectionCategory ?? policy.data.strategy,
          days: policy.data.lookbackDays,
        });
        if (parsed.success) {
          setCategory(parsed.data.category);
          setDays(parsed.data.days);
          if (user) {
            setViewError(writeDefaultModelView(user.id, parsed.data));
          }
          viewChosen.current = true;
        }
      }
    }
  }, [policy.data, user]);
  function rememberView(nextCategory: 'manual' | 'fastest' | 'cheapest', nextDays: number) {
    viewChosen.current = true;
    const parsed = defaultModelViewSchema.safeParse({ category: nextCategory, days: nextDays });
    if (parsed.success && user) setViewError(writeDefaultModelView(user.id, parsed.data));
  }
  const metrics = useQuery<UsageReport, ServiceError>({
    queryKey: ['usage', user?.id],
    queryFn: ({ signal }) => usage.get(signal),
    enabled: user?.role === 'ADMIN' && category !== 'manual',
    staleTime: 30000,
    refetchOnWindowFocus: false,
  });
  const eligible = useMemo(
    () =>
      models.filter(
        (model) =>
          model.enabled &&
          model.purpose !== 'embedding' &&
          model.availableToUsers &&
          (!freeOnly || model.pricing?.mode === 'free'),
      ),
    [models, freeOnly],
  );
  const metricReport = metrics.data;
  const loading = metrics.isFetching;
  const failed = Boolean(metrics.error);
  const ranking = useMemo(
    () =>
      observedCandidates(
        metricReport,
        eligible,
        category === 'fastest' ? 'fastest' : 'cheapest',
        days,
      ),
    [metricReport, eligible, category, days],
  );
  const choices =
    category === 'manual'
      ? eligible.map((model) => ({ value: model.id, label: model.name }))
      : ranking.candidates.map((model, index) => ({
          value: model.id,
          label: `${index + 1}. ${model.name} · ${category === 'fastest' ? Math.round(model.score).toLocaleString() + ' ms median' : formatCost({ amount: model.score, currency: ranking.currency! }) + ' / request'}`,
        }));
  const visible = choices.some((choice) => choice.value === selected);
  const save = useMutation<DefaultModelPolicy, ServiceError, string>({
    mutationFn: (id) =>
      modelAdmin?.setDefaultPolicy
        ? modelAdmin.setDefaultPolicy({
            strategy: 'manual',
            selectionCategory: category,
            modelId: id,
            lookbackDays: days,
            minimumSamples: 5,
            currency: ranking.currency ?? policy.data?.currency ?? 'USD',
          })
        : Promise.reject(new ServiceError('unavailable')),
    onSuccess: async () => {
      setNotice('Default model saved.');
      await client.invalidateQueries({ queryKey: ['default-model-policy'] });
      await client.invalidateQueries({ queryKey: ['models'] });
    },
    retry: false,
  });
  return (
    <section className="default-model-settings">
      <h2>Default model</h2>
      <p className="muted">
        Choose directly or select one of the top three observed models.{' '}
        <Link to="/usage">Review Analytics</Link>
      </p>
      {policy.data?.modelId && (
        <p className="muted">
          Current default:{' '}
          {models.find((model) => model.id === policy.data?.modelId)?.name ?? 'Unavailable model'}
        </p>
      )}
      <div className="control-row">
        <span>Choose from</span>
        <Select
          compact
          label="Default model category"
          value={category}
          options={[
            { value: 'manual', label: 'Admin-selected model' },
            { value: 'fastest', label: 'Fastest eligible models' },
            { value: 'cheapest', label: 'Cheapest eligible models' },
          ]}
          onChange={(value) => {
            if (value === 'manual' || value === 'fastest' || value === 'cheapest') {
              setCategory(value);
              rememberView(value, days);
              setSelected('');
              setNotice('');
            }
          }}
        />
      </div>
      {category !== 'manual' && (
        <div className="control-row">
          <span>Analytics period</span>
          <Select
            compact
            label="Default model analytics period"
            value={String(days)}
            options={[
              { value: '7', label: '7 days' },
              { value: '30', label: '30 days' },
              { value: '90', label: '90 days' },
            ]}
            onChange={(value) => {
              const nextDays = Number(value);
              if (nextDays === 7 || nextDays === 30 || nextDays === 90) {
                setDays(nextDays);
                rememberView(category, nextDays);
                setSelected('');
              }
            }}
          />
        </div>
      )}
      {category === 'manual' ? (
        <div className="control-row">
          <span>Default model</span>
          <Select
            compact
            label="Select default model"
            value={visible ? selected : ''}
            options={[
              { value: '', label: freeOnly ? 'Choose a free model' : 'Choose a model' },
              ...choices,
            ]}
            onChange={setSelected}
          />
        </div>
      ) : (
        <fieldset className="ranked-default-models" disabled={loading || failed || save.isPending}>
          <legend>
            {category === 'fastest' ? 'Top three fastest models' : 'Top three cheapest models'} ·{' '}
            {days} days
          </legend>
          {ranking.candidates.map((model, index) => (
            <label key={model.id} className="ranked-default-option">
              <input
                type="radio"
                name="observed-default-model"
                value={model.id}
                checked={visible && selected === model.id}
                onChange={() => setSelected(model.id)}
              />
              <span>
                <strong>
                  {index + 1}. {model.name}
                </strong>
                <small>
                  {category === 'fastest'
                    ? Math.round(model.score).toLocaleString() + ' ms median response'
                    : formatCost({ amount: model.score, currency: ranking.currency! }) +
                      ' average / priced request'}{' '}
                  · {model.samples} measured requests
                </small>
              </span>
            </label>
          ))}
          {!loading && !failed && ranking.candidates.length > 0 && (
            <p className="muted">Select one of these models, then set it as the default.</p>
          )}
        </fieldset>
      )}
      {category !== 'manual' && (
        <>
          <p className="muted">
            Based on this workspace's requests: fastest by median response time, cheapest by average
            cost per priced request. Needs at least five measured requests per model. Observed
            values, not benchmarks.
          </p>
          {loading && <p role="status">Loading observed models…</p>}
          {metrics.error && (
            <ServiceFailure
              error={metrics.error}
              onRetry={() => {
                void metrics.refetch();
              }}
            />
          )}
          {metricReport?.truncated && (
            <p className="muted">
              Rankings cover loaded receipts only, not complete workspace history.
            </p>
          )}
          {!loading && !failed && !choices.length && (
            <p role="status">
              {ranking.mixedCurrencies
                ? 'Observed costs use different currencies; they cannot be ranked together.'
                : 'No eligible measured models in this period. You can still select a model directly.'}
            </p>
          )}
        </>
      )}
      {freeOnly && selected && !visible && (
        <p className="muted">
          The selected model is outside the free-only filter. Your saved default has not changed.
        </p>
      )}
      {viewError && (
        <p role="status" className="field-error">
          {viewError}
        </p>
      )}
      {policy.error && <ServiceFailure error={policy.error} />}
      {save.error && <ServiceFailure error={save.error} />}
      {notice && <p role="status">{notice}</p>}
      <div className="default-model-actions">
        <Button
          variant="secondary"
          disabled={
            !modelAdmin?.setDefaultPolicy ||
            !visible ||
            save.isPending ||
            (category !== 'manual' && (loading || failed))
          }
          busy={save.isPending}
          onClick={() => save.mutate(selected)}
        >
          Set as default model
        </Button>
      </div>
      <p className="muted">
        The chosen model becomes the explicit default. It will not switch automatically when
        rankings change.
      </p>
    </section>
  );
}
