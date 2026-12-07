import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowDownload20Regular } from '../../components/ui/appIcons';
import { Button } from '../../components/primitives';
import { Select } from '../../components/ui/Select';
import { Switch } from '../../components/ui/Switch';
import { importOpenApi } from '../../domain/pluginApi';
import type { ApiFields, ApiOperation } from '../../domain/pluginApi';
import { keyLabels, keyMethods } from '../../domain/pluginPresets';
import type { KeyMethod, PresetPart } from '../../domain/pluginPresets';
import { PasswordInput } from '../../components/ui/PasswordInput';

/**
 * The API connection being edited: the connector fields, how the key is sent and its plain values (blank keeps the stored
 * key), and the access group.
 */
export type ApiDraft = ApiFields & {
  method: KeyMethod;
  user: string;
  secret: string;
  groupId: string;
  hasKey: boolean;
};
/** The MCP connection being edited. */
export type McpDraft = { url: string; key: string; groups: string; tools: string; hasKey: boolean };
/** A choice in a group list. */
export type GroupOption = { value: string; label: string };

/** An empty API connection with the usual field names filled in. */
export const blankApi: ApiDraft = {
  listUrl: '',
  itemsPointer: '',
  idField: 'id',
  titleField: 'title',
  textField: 'body',
  versionField: 'updated_at',
  nextPointer: '',
  authHeader: 'Authorization',
  method: 'bearer',
  user: '',
  secret: '',
  groupId: '',
  hasKey: false,
};
/** An empty MCP connection, usable by everyone once set up. */
export const blankMcp: McpDraft = { url: '', key: '', groups: 'kb-all', tools: '', hasKey: false };

/** A labelled field with an optional hint under it; every field in a grid lines up at the top. */
export function Field({
  label,
  value,
  onChange,
  hint,
  type = 'text',
  required = false,
  placeholder,
  wide = false,
  multiline = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  type?: 'text' | 'url' | 'password';
  required?: boolean;
  placeholder?: string;
  wide?: boolean;
  multiline?: boolean;
}) {
  const id = useId();
  const described = hint ? id + '-hint' : undefined;
  return (
    <div className={'form-field plugin-field' + (wide ? ' plugin-field--wide' : '')}>
      <label htmlFor={id}>{label}</label>
      {multiline ? (
        <textarea
          id={id}
          rows={4}
          value={value}
          placeholder={placeholder}
          spellCheck={false}
          aria-describedby={described}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : type === 'password' ? (
        <PasswordInput
          id={id}
          required={required}
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          aria-describedby={described}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <input
          id={id}
          type={type}
          required={required}
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          aria-describedby={described}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {hint && (
        <p id={described} className="muted plugin-field-hint">
          {hint}
        </p>
      )}
    </div>
  );
}

/** A titled block of the plugin form. */
export function FormSection({
  title,
  children,
  aside,
}: {
  title: string;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <section className="plugin-form-section">
      <header>
        <h3>{title}</h3>
        {aside}
      </header>
      {children}
    </section>
  );
}

/** Pastes an OpenAPI or Swagger document and picks one of its list operations to fill the API fields. */
function OpenApiImport({ onPick }: { onPick: (fields: ApiFields) => void }) {
  const [text, setText] = useState('');
  const [operations, setOperations] = useState<ApiOperation[]>([]);
  const [problem, setProblem] = useState('');
  const read = () => {
    try {
      const found = importOpenApi(text);
      setOperations(found);
      setProblem(found.length ? '' : 'No GET operation in it returns a list.');
    } catch (error) {
      setOperations([]);
      setProblem((error as Error).message);
    }
  };
  return (
    <div className="plugin-openapi">
      <Field
        label="OpenAPI or Swagger document (JSON)"
        value={text}
        onChange={setText}
        multiline
        wide
        placeholder='{"openapi": "3.0.0", "paths": { ... } }'
      />
      <Button variant="secondary" disabled={!text.trim()} onClick={read}>
        <ArrowDownload20Regular aria-hidden="true" />
        Read operations
      </Button>
      {problem && (
        <p className="field-error" role="alert">
          {problem}
        </p>
      )}
      {operations.length > 0 && (
        <Select
          label="Operation to sync"
          value=""
          options={[
            { value: '', label: 'Choose an operation…' },
            ...operations.map((operation, index) => ({
              value: String(index),
              label: operation.label,
            })),
          ]}
          onChange={(value) => {
            const chosen = operations[Number(value)];
            if (chosen) onPick(chosen.fields);
          }}
        />
      )}
    </div>
  );
}

/**
 * The words a template's addresses still ask for (the site name in YOUR-SITE.atlassian.net, a project id). The addresses
 * below are filled in as they are typed. Shown in Add and Configure alike, whenever an address still has one.
 */
export function PartsSection({
  parts,
  values,
  onChange,
}: {
  parts: readonly PresetPart[];
  values: Readonly<Record<string, string>>;
  onChange: (values: Record<string, string>) => void;
}) {
  if (!parts.length) return null;
  return (
    <div className="plugin-form-grid plugin-parts">
      {parts.map((part) => (
        <Field
          key={part.token}
          label={part.label}
          value={values[part.token] ?? ''}
          wide
          placeholder={part.placeholder}
          hint={part.hint ?? 'Replaces ' + part.token + ' in the addresses below.'}
          onChange={(next) => onChange({ ...values, [part.token]: next })}
        />
      ))}
    </div>
  );
}

/**
 * The API connection of an added plugin: the list address, the key (typed as plain values and sent the chosen way), the
 * access group, and under Advanced the JSON fields. Import OpenAPI fills the fields from an API description.
 */
export function ApiSection({
  value,
  onChange,
  groups,
}: {
  value: ApiDraft;
  onChange: (value: ApiDraft) => void;
  groups: GroupOption[];
}) {
  const [advanced, setAdvanced] = useState(false);
  const [importing, setImporting] = useState(false);
  const set = (key: keyof ApiDraft) => (next: string) => onChange({ ...value, [key]: next });
  const labels = keyLabels(value.method);
  const keep = value.hasKey ? 'Blank keeps the saved key. ' : '';
  return (
    <div className="plugin-form-grid">
      <Field
        label="List URL"
        type="url"
        value={value.listUrl}
        onChange={set('listUrl')}
        wide
        placeholder="https://api.example.com/articles"
        hint="Returns a JSON list of the records to import."
      />
      <div className="form-field plugin-field plugin-field--wide">
        <span className="field-label">Key</span>
        <Select
          label="How the key is sent"
          value={value.method}
          options={keyMethods.map((entry) => ({ ...entry }))}
          onChange={(method) => onChange({ ...value, method: method as KeyMethod })}
        />
      </div>
      {labels?.user && <Field label={labels.user} value={value.user} onChange={set('user')} wide />}
      {labels && (
        <Field
          label={labels.secret}
          type="password"
          value={value.secret}
          onChange={set('secret')}
          wide
          hint={keep + 'Encrypted at rest and never shown again.'}
        />
      )}
      {!labels && value.hasKey && (
        <p className="muted plugin-field--wide plugin-field-hint">Saving removes the saved key.</p>
      )}
      <div className="form-field plugin-field plugin-field--wide">
        <span className="field-label">Access group</span>
        <Select
          label="Access group for synced items"
          value={value.groupId}
          onChange={set('groupId')}
          options={[{ value: '', label: 'The REST / JSON plugin’s group' }, ...groups]}
        />
      </div>
      <div className="setting-row plugin-field--wide">
        <span>Advanced fields</span>
        <Switch label="Advanced API fields" checked={advanced} onChange={setAdvanced} />
      </div>
      {advanced && (
        <>
          <div className="plugin-field--wide plugin-api-start">
            <Button
              variant="secondary"
              onClick={() => setImporting((on) => !on)}
              aria-expanded={importing}
            >
              <ArrowDownload20Regular aria-hidden="true" />
              Import OpenAPI
            </Button>
          </div>
          {importing && (
            <div className="plugin-field--wide">
              <OpenApiImport
                onPick={(fields) => {
                  onChange({ ...value, ...fields });
                  setImporting(false);
                }}
              />
            </div>
          )}
          <Field
            label="Key header"
            value={value.authHeader}
            onChange={set('authHeader')}
            hint="Usually Authorization."
          />
          <Field
            label="Items pointer"
            value={value.itemsPointer}
            onChange={set('itemsPointer')}
            placeholder="/data"
            hint="Where the list is. Blank: the response is the list."
          />
          <Field
            label="Next page pointer"
            value={value.nextPointer}
            onChange={set('nextPointer')}
            placeholder="/links/next"
            hint="Where the next page’s address is."
          />
          <Field label="Id field" value={value.idField} onChange={set('idField')} />
          <Field label="Title field" value={value.titleField} onChange={set('titleField')} />
          <Field label="Text field" value={value.textField} onChange={set('textField')} />
          <Field
            label="Version field"
            value={value.versionField}
            onChange={set('versionField')}
            hint="Unchanged versions are skipped."
          />
        </>
      )}
    </div>
  );
}

/** The MCP connection: the server, an optional key, and under Advanced who may use it and which tools. */
export function McpSection({
  value,
  onChange,
}: {
  value: McpDraft;
  onChange: (value: McpDraft) => void;
}) {
  const [advanced, setAdvanced] = useState(false);
  const set = (key: keyof McpDraft) => (next: string) => onChange({ ...value, [key]: next });
  return (
    <div className="plugin-form-grid">
      <Field
        label="MCP server URL"
        type="url"
        value={value.url}
        onChange={set('url')}
        wide
        placeholder="https://mcp.example.com/mcp"
        hint="Streamable HTTP over HTTPS."
      />
      <Field
        label={value.hasKey ? 'New token (blank keeps it)' : 'Token (optional)'}
        type="password"
        value={value.key}
        wide
        onChange={set('key')}
        hint="Sent as a bearer token. Encrypted at rest and never shown again."
      />
      <div className="setting-row plugin-field--wide">
        <span>Advanced fields</span>
        <Switch label="Advanced MCP fields" checked={advanced} onChange={setAdvanced} />
      </div>
      {advanced && (
        <>
          <Field
            label="Groups that may use it"
            value={value.groups}
            onChange={set('groups')}
            hint="Group ids, separated by commas."
          />
          <Field
            label="Allowed tools"
            value={value.tools}
            onChange={set('tools')}
            hint="Tool names, separated by commas. Blank: pick after a test."
          />
        </>
      )}
    </div>
  );
}
