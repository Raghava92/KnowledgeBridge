import { Dialog } from '../../components/primitives';
import { Add20Regular } from '../../components/ui/appIcons';
import { ItemIcon } from '../../components/ui/ItemIcon';
import { modelPresets } from '../../domain/modelPresets';
import type { ModelPreset } from '../../domain/modelPresets';

/**
 * The first step of Add model, laid out like Add plugin: start a new model from scratch, or from a provider preset that
 * fills in everything but the API key. Either choice opens the model form.
 */
export function ModelStartDialog({
  open,
  onPick,
  onClose,
}: {
  open: boolean;
  onPick: (preset: ModelPreset | null) => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      title="Add a model"
      className="plugin-dialog model-start-dialog"
      lightDismiss
      onClose={onClose}
      description="Pick a provider to set its connection format, or start a new model. The model is tested as soon as you save it."
    >
      <div className="plugin-start">
        <ul className="plugin-gallery" aria-label="Model presets">
          <li>
            <button type="button" className="plugin-gallery-item" onClick={() => onPick(null)}>
              <span className="plugin-gallery-icon" aria-hidden="true">
                <Add20Regular />
              </span>
              <span className="plugin-gallery-text">
                <strong>New model</strong>
                <small>Any OpenAI-compatible, Anthropic, Gemini or Ollama model.</small>
              </span>
              <span className="plugin-connection-badge">Any</span>
            </button>
          </li>
          {modelPresets.map((preset) => (
            <li key={preset.id}>
              <button type="button" className="plugin-gallery-item" onClick={() => onPick(preset)}>
                <ItemIcon
                  icon={null}
                  name={preset.name}
                  clues={[preset.id, preset.provider, preset.endpoint]}
                />
                <span className="plugin-gallery-text">
                  <strong>{preset.name}</strong>
                  <small>{preset.description}</small>
                </span>
                <span className="plugin-connection-badge">{preset.key ? 'API key' : 'No key'}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}
