import { useState } from 'react';
import { DateField } from '../../components/ui/DateTimeFields';
import { dateValue } from '../../domain/reminderWhen';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ServiceError } from '../../services/errors';
import type { AuditEntry } from '../../services/accessService';
import { Button } from '../../components/primitives';
import { Dialog } from '../../components/primitives';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { Select } from '../../components/ui/Select';
import { Pager } from '../../components/ui/Pager';
import { useAccessData } from './useAccessData';

const labels: Record<string, string> = {
  'user.create': 'Added a person',
  'user.update': 'Changed a person',
  'user.password-reset': 'Set a new password for',
  'user.unlock': 'Unlocked',
  'user.sign-out': 'Signed out everywhere',
  'user.delete': 'Deleted the account of',
  'password.change': 'Changed their own password',
  'password.change.rejected': 'Failed to change their password',
  'login.locked': 'Account locked after failed sign-ins',
  'group.create': 'Created a group',
  'group.update': 'Edited a group',
  'group.delete': 'Deleted a group',
  'group.members': 'Changed group members',
  'group.move-members': 'Moved people between groups',
  'model.create': 'Added an AI model',
  'model.update': 'Changed an AI model',
  'model.delete': 'Removed an AI model',
  'model.enable': 'Enabled an AI model',
  'model.disable': 'Disabled an AI model',
  'model.default': 'Changed the default model',
  'knowledge.lock': 'Locked retrieval of',
  'knowledge.unlock': 'Unlocked retrieval of',
  'knowledge.delete': 'Deleted knowledge',
  'knowledge.purge': 'Permanently deleted knowledge',
  'audit.clear': 'Cleared the activity log',
  'cache.clear': 'Cleared the answer cache',
  'cache.settings': 'Changed answer cache settings',
  'knowledge.empty-trash': 'Emptied Trash',
  'knowledge.move': 'Moved knowledge to another group',
  'ops.reindex': 'Started a re-index',
};

const ranges = [
  { value: 'all', label: 'All loaded' },
  { value: '1', label: 'Last 24 hours' },
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
];

export function ActivityTab({ onNotice }: { onNotice?: (message: string) => void } = {}) {
  const { access, me } = useAccessData();
  const client = useQueryClient();
  const [clearing, setClearing] = useState(false);
  const [typed, setTyped] = useState('');
  const [range, setRange] = useState('all');
  const [day, setDay] = useState('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(10);
  const clear = useMutation<void, ServiceError, void>({
    mutationFn: () =>
      access ? access.clearAudit('CLEAR') : Promise.reject(new ServiceError('unavailable')),
    onSuccess: async () => {
      setClearing(false);
      setTyped('');
      onNotice?.('Activity log cleared.');
      await client.invalidateQueries({ queryKey: ['access-audit'] });
    },
  });
  const entries = useQuery<AuditEntry[], ServiceError>({
    queryKey: ['access-audit', me?.id],
    enabled: Boolean(access),
    refetchInterval: 120_000,
    queryFn: ({ signal }) =>
      access ? access.audit(500, signal) : Promise.reject(new ServiceError('unavailable')),
  });
  if (entries.isPending) return <LoadingState label="Loading activity…" />;
  if (entries.error)
    return (
      <ServiceFailure
        error={entries.error}
        onRetry={() => {
          void entries.refetch();
        }}
      />
    );
  // Newest first; a date or a range narrows the list, and the table shows 100 rows per page.
  const cutoff = range === 'all' ? -Infinity : Date.now() - Number(range) * 86_400_000;
  const matching = entries.data.filter((entry) => {
    const time = Date.parse(entry.at);
    return time >= cutoff && (!day || dateValue(new Date(entry.at)) === day);
  });
  const current = Math.min(page, Math.max(0, Math.ceil(matching.length / size) - 1));
  const shown = matching.slice(current * size, current * size + size);
  return (
    <div className="page-stack activity-page">
      <div className="activity-bar">
        <Select
          compact
          label="Activity range"
          value={range}
          options={ranges}
          onChange={(value) => {
            setRange(value);
            setDay('');
            setPage(0);
          }}
        />
        <div className="activity-date">
          <DateField
            label="Activity on date"
            placeholder="Any date"
            value={day}
            onChange={(value) => {
              setDay(value);
              setRange('all');
              setPage(0);
            }}
          />
          {day && (
            <Button
              variant="ghost"
              onClick={() => {
                setDay('');
                setPage(0);
              }}
            >
              Clear date
            </Button>
          )}
        </div>
        <span className="activity-spacer" />
        <Button
          variant="secondary"
          busy={entries.isFetching}
          onClick={() => {
            void entries.refetch();
          }}
        >
          Refresh
        </Button>
        <Button
          variant="ghost"
          className="destructive-action"
          onClick={() => {
            clear.reset();
            setTyped('');
            setClearing(true);
          }}
        >
          Clear activity
        </Button>
      </div>
      <div className="list-pager list-pager-top">
        <Pager
          total={matching.length}
          page={current}
          size={size}
          onPage={setPage}
          onSize={setSize}
          newer="Newer entries"
          older="Older entries"
        />
      </div>
      {entries.data.length === 0 ? (
        <p className="muted">Nothing has been recorded yet.</p>
      ) : matching.length === 0 ? (
        <p className="muted">No activity in this period.</p>
      ) : (
        <div className="table-scroll">
          <table className="knowledge-table">
            <caption className="sr-only">Administration activity</caption>
            <thead>
              <tr>
                <th scope="col" className="col-when">
                  Date
                </th>
                <th scope="col" className="col-who">
                  User
                </th>
                <th scope="col">Action</th>
                <th scope="col">Details</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((entry) => (
                <tr key={entry.id}>
                  <td className="col-when">{new Date(entry.at).toLocaleString()}</td>
                  <td className="col-who">
                    {entry.actor ?? <span className="muted">System</span>}
                  </td>
                  <td>
                    {labels[entry.action] ?? entry.action}
                    {entry.target ? <span className="muted"> · {entry.target}</span> : null}
                  </td>
                  <td>{entry.detail ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Dialog
        open={clearing}
        title="Clear activity log?"
        description="All entries will be deleted."
        onClose={() => setClearing(false)}
        busy={clear.isPending}
      >
        <form
          className="login-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (typed === 'CLEAR') clear.mutate();
          }}
        >
          <label className="form-field">
            Type CLEAR to confirm
            <input
              autoFocus
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          {clear.error && <ServiceFailure error={clear.error} />}
          <div className="dialog-actions">
            <Button
              variant="secondary"
              onClick={() => setClearing(false)}
              disabled={clear.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              type="submit"
              busy={clear.isPending}
              disabled={typed !== 'CLEAR'}
            >
              Clear activity
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
