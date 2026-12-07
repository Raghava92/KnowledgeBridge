import { useState } from 'react';
import type { z } from 'zod';
import { Add20Regular, Delete20Regular, Edit20Regular } from '../../components/ui/appIcons';
import { Button } from '../../components/primitives';
import { Select } from '../../components/ui/Select';
import { knowledgeTagSchema } from '../../domain/knowledge';

type Tag = z.infer<typeof knowledgeTagSchema>;
type ListField = 'aliases' | 'teams' | 'projects';
const kindLabels: Record<Tag['kind'], string> = {
  person: 'Person',
  project: 'Project',
  team: 'Team',
};
const kindOptions = (['person', 'project', 'team'] as const).map((value) => ({
  value,
  label: kindLabels[value],
}));
const COMMAS = 'Separate with commas';

/** "Ana, Ana P." → ["Ana", "Ana P."]; blank entries are dropped. */
const split = (text: string) =>
  text
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

/** The editable form of one entity: lists are typed as comma-separated text. */
interface Draft {
  kind: Tag['kind'];
  name: string;
  email: string;
  phone: string;
  aliases: string;
  teams: string;
  projects: string;
}
const blank: Draft = {
  kind: 'person',
  name: '',
  email: '',
  phone: '',
  aliases: '',
  teams: '',
  projects: '',
};
const toDraft = (tag: Tag): Draft => ({
  kind: tag.kind,
  name: tag.name,
  email: tag.email ?? '',
  phone: tag.phone ?? '',
  aliases: tag.aliases?.join(', ') ?? '',
  teams: tag.teams?.join(', ') ?? '',
  projects: tag.projects?.join(', ') ?? '',
});

/** The draft as a tag: person-only fields are dropped for projects and teams, empty fields are left out. */
function toTag(draft: Draft) {
  const person = draft.kind === 'person';
  const list = (field: ListField, keep: boolean) => {
    const values = keep ? split(draft[field]) : [];
    return values.length ? { [field]: values } : {};
  };
  return knowledgeTagSchema.safeParse({
    name: draft.name,
    kind: draft.kind,
    ...(person && draft.email.trim() ? { email: draft.email.trim() } : {}),
    ...(person && draft.phone.trim() ? { phone: draft.phone.trim() } : {}),
    ...list('teams', person),
    ...list('projects', person),
    ...list('aliases', true),
  });
}

/**
 * The people, projects and teams a folder is about, with the same fields as an item's entities. Every item in the
 * folder carries them in search, and a question can tag them with #.
 */
export function FolderEntities({
  tags,
  onChange,
}: {
  tags: readonly Tag[];
  onChange: (tags: Tag[]) => void;
}) {
  const [editing, setEditing] = useState<{ index: number | null; draft: Draft } | null>(null);
  const [problem, setProblem] = useState('');
  const field = (key: keyof Omit<Draft, 'kind'>) => (event: { target: { value: string } }) =>
    setEditing((current) =>
      current ? { ...current, draft: { ...current.draft, [key]: event.target.value } } : current,
    );
  const save = () => {
    if (!editing) return;
    const parsed = toTag(editing.draft);
    if (!parsed.success) {
      setProblem('Enter a name and, if given, a valid email. Lists take up to 20 names.');
      return;
    }
    const duplicate = tags.some(
      (tag, index) =>
        index !== editing.index &&
        tag.kind === parsed.data.kind &&
        tag.name.toLowerCase() === parsed.data.name.toLowerCase(),
    );
    if (duplicate) {
      setProblem(parsed.data.name + ' is already tagged.');
      return;
    }
    onChange(
      editing.index === null
        ? [...tags, parsed.data]
        : tags.map((tag, index) => (index === editing.index ? parsed.data : tag)),
    );
    setEditing(null);
    setProblem('');
  };
  const draft = editing?.draft;
  return (
    <fieldset className="folder-entities">
      <legend>
        Entities <span className="muted">(optional)</span>
      </legend>
      {tags.length > 0 && (
        <ul className="saved-entities" aria-label="Tagged entities">
          {tags.map((tag, index) => (
            <li className="saved-entity" key={tag.kind + ':' + tag.name}>
              <div>
                <strong>{tag.name}</strong>
                <small>
                  {[kindLabels[tag.kind], tag.email, tag.phone].filter(Boolean).join(' · ')}
                </small>
              </div>
              <Button
                iconOnly
                type="button"
                variant="ghost"
                title={'Edit ' + tag.name}
                onClick={() => {
                  setProblem('');
                  setEditing({ index, draft: toDraft(tag) });
                }}
              >
                <Edit20Regular aria-hidden="true" />
              </Button>
              <Button
                iconOnly
                type="button"
                variant="ghost"
                title={'Remove ' + tag.name}
                onClick={() => onChange(tags.filter((_, i) => i !== index))}
              >
                <Delete20Regular aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {draft ? (
        <div
          className="entity-form"
          role="group"
          aria-label={editing.index === null ? 'New entity' : 'Edit entity'}
        >
          <div className="form-field">
            <span className="field-label">Type</span>
            <Select
              label="Entity type"
              value={draft.kind}
              options={kindOptions}
              onChange={(kind) => {
                if (kind === 'person' || kind === 'project' || kind === 'team')
                  setEditing({ ...editing, draft: { ...draft, kind } });
              }}
            />
          </div>
          <label className="form-field">
            Name
            <input value={draft.name} maxLength={120} autoFocus onChange={field('name')} />
          </label>
          {draft.kind === 'person' && (
            <>
              <label className="form-field">
                Email
                <input type="email" value={draft.email} maxLength={254} onChange={field('email')} />
              </label>
              <label className="form-field">
                Phone
                <input type="tel" value={draft.phone} maxLength={40} onChange={field('phone')} />
              </label>
              <label className="form-field">
                Teams
                <input value={draft.teams} placeholder={COMMAS} onChange={field('teams')} />
              </label>
              <label className="form-field">
                Projects
                <input value={draft.projects} placeholder={COMMAS} onChange={field('projects')} />
              </label>
            </>
          )}
          <label className="form-field">
            Other names
            <input value={draft.aliases} placeholder={COMMAS} onChange={field('aliases')} />
          </label>
          {problem && (
            <p className="field-error" role="alert">
              {problem}
            </p>
          )}
          <div className="entity-form-actions">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setEditing(null);
                setProblem('');
              }}
            >
              Cancel
            </Button>
            <Button type="button" variant="secondary" disabled={!draft.name.trim()} onClick={save}>
              {editing.index === null ? 'Add entity' : 'Save entity'}
            </Button>
          </div>
        </div>
      ) : (
        <Button
          type="button"
          variant="ghost"
          className="entity-add"
          onClick={() => {
            setProblem('');
            setEditing({ index: null, draft: blank });
          }}
        >
          <Add20Regular aria-hidden="true" />
          Add entity
        </Button>
      )}
    </fieldset>
  );
}
