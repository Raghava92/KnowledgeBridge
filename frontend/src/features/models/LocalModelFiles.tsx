import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ImportJob, LocalOptions, ModelAdminService } from '../../services/modelAdminService';
import { normalizeServiceError, ServiceError } from '../../services/errors';
import { Button } from '../../components/primitives';
import { Select } from '../../components/ui/Select';
import { ServiceFailure } from '../../components/ui/ServiceFailure';

function suggestedName(path: string): string {
  const file = path.split('/').pop() ?? '';
  const base = file.replace(/\.gguf$/i, '').replace(/-\d{5}-of-\d{5}$/, '');
  const cleaned = base
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .slice(0, 60);
  return cleaned || 'my-model';
}

function size(bytes: number): string {
  if (!bytes) return '';
  const gb = bytes / 1024 ** 3;
  return gb >= 1
    ? ' · ' + gb.toFixed(1) + ' GB'
    : ' · ' + Math.max(1, Math.round(bytes / 1024 ** 2)) + ' MB';
}

/**
 * Where a local model's files live: a folder on the server PC (registered with the runtime on request) or a runtime
 * on another computer that the operator has allowed. Nothing is downloaded or loaded by the browser.
 */
export function LocalModelFiles({
  service,
  endpoint,
  onRegistered,
  onRemote,
}: {
  service: ModelAdminService;
  endpoint: string;
  onRegistered: (model: string) => void;
  onRemote: (url: string) => void;
}) {
  const options = useQuery<LocalOptions, ServiceError>({
    queryKey: ['local-model-options'],
    retry: false,
    queryFn: ({ signal }) =>
      service.localOptions
        ? service.localOptions(signal)
        : Promise.reject(new ServiceError('unavailable')),
  });
  const [path, setPath] = useState('');
  const [name, setName] = useState('');
  const [jobId, setJobId] = useState<string | null>(null);
  const [failure, setFailure] = useState<ServiceError | null>(null);
  const [remote, setRemote] = useState('');
  const job = useQuery<ImportJob, ServiceError>({
    queryKey: ['local-model-import', jobId],
    enabled: Boolean(jobId && service.importStatus),
    retry: false,
    queryFn: ({ signal }) => service.importStatus!(jobId!, signal),
    refetchInterval: (query) =>
      query.state.data && ['done', 'failed'].includes(query.state.data.status) ? false : 2000,
  });
  const finished = job.data?.status === 'done' ? job.data : null;
  const running = Boolean(jobId) && !job.data?.status.match(/^(done|failed)$/);

  async function register() {
    setFailure(null);
    try {
      const started = await service.importWeights!(path, name || suggestedName(path));
      setJobId(started.id);
    } catch (error) {
      setFailure(new ServiceError(normalizeServiceError(error).code));
    }
  }

  if (!service.localOptions) return null;
  if (options.isLoading)
    return (
      <p className="muted" role="status">
        Looking for model files…
      </p>
    );
  if (options.error || !options.data)
    return options.error ? <ServiceFailure error={options.error} /> : null;
  const data = options.data;
  const chosen = data.weights.find((weight) => weight.path === path);

  return (
    <div className="model-files" aria-label="Model files">
      <h3>Model files</h3>
      {!data.configured ? (
        <p className="muted">
          To use model weights you keep on disk, set <code>KB_MODELS_DIR</code> in{' '}
          <code>backend/config/local.properties</code> to the folder that holds them (GGUF files or
          safetensors folders), then restart the backend.
        </p>
      ) : data.weights.length === 0 ? (
        <p className="muted">
          No GGUF files or safetensors folders were found in the models folder.
        </p>
      ) : (
        <>
          <Select
            label="Weights in the models folder"
            value={path}
            options={[
              { value: '', label: 'Select a model file' },
              ...data.weights.map((weight) => ({
                value: weight.path,
                label: weight.path + size(weight.sizeBytes),
              })),
            ]}
            onChange={(value) => {
              setPath(value);
              setName(value ? suggestedName(value) : '');
              setJobId(null);
              setFailure(null);
            }}
          />
          {chosen && (
            <label className="form-field">
              Model name in the runtime
              <input
                value={name}
                maxLength={62}
                pattern="[a-z0-9][a-z0-9._-]*"
                onChange={(event) => setName(event.target.value.toLowerCase())}
              />
              <small className="muted">
                It is registered as <code>kb-{name || suggestedName(chosen.path)}</code>. Only
                lowercase letters, digits, dots, dashes and underscores.
              </small>
            </label>
          )}
          {chosen && (
            <Button
              type="button"
              variant="secondary"
              disabled={running || !data.importAvailable}
              onClick={() => {
                void register();
              }}
            >
              Register with the runtime
            </Button>
          )}
          {!data.importAvailable && (
            <p className="muted">
              Set <code>KB_OLLAMA_COMMAND</code> so the backend can register files with the runtime.
            </p>
          )}
        </>
      )}
      {failure && <ServiceFailure error={failure} />}
      {job.error && <ServiceFailure error={job.error} />}
      {running && (
        <p role="status">
          Registering the model files with the runtime. Large files can take several minutes.
        </p>
      )}
      {job.data?.status === 'failed' && (
        <p role="alert">{job.data.message ?? 'The import failed.'}</p>
      )}
      {finished && (
        <>
          <p role="status">{finished.message ?? 'Registered.'}</p>
          <Button type="button" variant="secondary" onClick={() => onRegistered(finished.name)}>
            Use {finished.name}
          </Button>
        </>
      )}
      {data.remoteHosts.length > 0 && (
        <div className="model-remote">
          <h3>Runtime on another computer</h3>
          <label className="form-field">
            Runtime address
            <input
              type="url"
              value={remote}
              placeholder={'http://' + data.remoteHosts[0] + ':11434/v1'}
              maxLength={500}
              onChange={(event) => setRemote(event.target.value)}
            />
            <small className="muted">
              Allowed hosts: {data.remoteHosts.join(', ')}. The address must be on this list.
              Traffic is not encrypted unless you use https or a VPN/SSH tunnel.
            </small>
          </label>
          <Button
            type="button"
            variant="secondary"
            disabled={!remote.trim() || remote.trim() === endpoint}
            onClick={() => onRemote(remote.trim())}
          >
            Use this runtime
          </Button>
        </div>
      )}
    </div>
  );
}
