import { PluginTile, pluginMenu } from './PluginTile';
import { Button } from '../../components/primitives';
import { pluginPresets } from '../../domain/pluginPresets';
import type { PluginPreset } from '../../domain/pluginPresets';

/**
 * A ready plugin not in the workspace yet, as a tile in the "Available to add" list: its icon and name, what it connects
 * through and what it reads, then Add, which opens the same form as Configure with the template filled in.
 */
export function PresetCard({ preset, onSetUp }: { preset: PluginPreset; onSetUp: () => void }) {
  const homepage = preset.homepage.includes('YOUR-') ? null : preset.homepage;
  return (
    <PluginTile
      name={preset.name}
      icon={null}
      clues={[preset.id, preset.homepage]}
      connection={preset.active}
      state="available"
      detail={preset.description}
      menu={pluginMenu({ add: onSetUp, homepage })}
      actions={
        <Button variant="secondary" aria-label={'Add ' + preset.name} onClick={onSetUp}>
          Add
        </Button>
      }
    />
  );
}

/** The ready plugins still to add: those whose name no plugin in the workspace uses yet. */
export function presetsToAdd(added: readonly { name: string }[]): readonly PluginPreset[] {
  const names = new Set(added.map((item) => item.name.trim().toLowerCase()));
  return pluginPresets.filter((preset) => !names.has(preset.name.toLowerCase()));
}
