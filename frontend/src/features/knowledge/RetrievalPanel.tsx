import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RetrievalSettings } from '../../domain/media';
import type { ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';
import { Switch } from '../../components/ui/Switch';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { InfoTip } from '../../components/ui/InfoTip';

/** Search quality: section pages with context lines, the optional AI reranker and the minimum match score. */
export function RetrievalPanel({ onNotice }: { onNotice: (message: string) => void }) {
  const { connectors } = useServices();
  const client = useQueryClient();
  const settings = useQuery<RetrievalSettings, ServiceError>({
    queryKey: ['retrieval-settings'],
    enabled: Boolean(connectors),
    queryFn: ({ signal }) => connectors!.retrieval(signal),
  });
  const save = useMutation<RetrievalSettings, ServiceError, RetrievalSettings>({
    mutationFn: (value) => connectors!.saveRetrieval(value),
    onSuccess: (value, sent) => {
      const before = settings.data;
      client.setQueryData(['retrieval-settings'], value);
      if (before && before.sections !== sent.sections)
        onNotice('Saved. Re-index all documents below so every item uses the new indexing.');
    },
    retry: false,
  });
  if (!connectors) return null;
  const data = settings.data;
  const change = (patch: Partial<RetrievalSettings>) => {
    if (data) save.mutate({ ...data, ...patch });
  };
  return (
    <section className="maint retrieval-panel" aria-labelledby="search-quality">
      <header className="maint-head">
        <h2 id="search-quality">Search quality</h2>
      </header>
      <div className="setting-row">
        <span className="setting-name">
          Section indexing
          <InfoTip
            label="About section indexing"
            text="Splits documents into sections and tags each passage with its title, heading, page or timestamp, so citations point to the exact location. Re-index after changing this setting."
          />
        </span>
        <Switch
          label="Labelled sections"
          checked={data?.sections ?? true}
          disabled={!data || save.isPending}
          onChange={(sections) => change({ sections })}
        />
      </div>
      <div className="setting-row">
        <span className="setting-name">
          Local reranker
          <InfoTip
            label="About the local reranker"
            text="Re-scores the top search results with the ms-marco-MiniLM-L-6-v2 cross-encoder to improve relevance before an answer is written."
          />
        </span>
        <Switch
          label="Local reranker"
          checked={data?.localRerank ?? true}
          disabled={!data || save.isPending}
          onChange={(localRerank) => change({ localRerank })}
        />
      </div>
      <div className="setting-row">
        <span className="setting-name">
          AI reranking
          <InfoTip
            label="About AI reranking"
            text="Lets the answer model re-order the top results. Adds one model request per question and is skipped for restricted knowledge."
          />
        </span>
        <Switch
          label="AI reranking"
          checked={data?.rerank ?? false}
          disabled={!data || save.isPending}
          onChange={(rerank) => change({ rerank })}
        />
      </div>
      <label className="setting-row" htmlFor="min-score">
        <span className="setting-name">
          Minimum score
          <InfoTip
            label="About the minimum score"
            text="Passages scoring below this threshold are excluded. Set to 0 to keep all matches."
          />
        </span>
        <input
          id="min-score"
          type="number"
          min={0}
          max={1}
          step={0.05}
          value={data?.minScore ?? 0}
          disabled={!data || save.isPending}
          onChange={(event) => {
            const value = Number(event.target.value);
            if (Number.isFinite(value) && value >= 0 && value <= 1) change({ minScore: value });
          }}
        />
      </label>
      {settings.error && <ServiceFailure error={settings.error} />}
      {save.error && <ServiceFailure error={save.error} />}
    </section>
  );
}
