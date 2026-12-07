import { useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button, Dialog } from '../../components/primitives';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { ServiceError } from '../../services/errors';
import type { GroupBudget } from '../../services/budgetService';
import { useServices } from '../../services/ServicesProvider';

/** "1.20 USD of 5.00 USD" for the groups table, or "No limit". */
export function budgetLabel(budget: GroupBudget | undefined): string {
  if (!budget) return 'No limit';
  const money = (value: number) =>
    new Intl.NumberFormat(undefined, { style: 'currency', currency: budget.currency }).format(
      value,
    );
  return money(budget.spentThisMonth) + ' of ' + money(budget.monthlyLimit);
}

/**
 * Sets, changes or removes a group's monthly AI spending limit. Once the group's members have spent the limit in the
 * current UTC month, their questions are refused until an administrator raises it or the month ends.
 */
export function BudgetDialog({
  group,
  budget,
  onClose,
  onDone,
}: {
  group: { id: string; name: string } | null;
  budget: GroupBudget | undefined;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { budgets } = useServices();
  const [limit, setLimit] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [error, setError] = useState<ServiceError | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const key = group ? group.id + ':' + (budget ? budget.monthlyLimit + budget.currency : '') : null;
  if (key !== loaded) {
    setLoaded(key);
    setError(null);
    setLimit(budget ? String(budget.monthlyLimit) : '');
    setCurrency(budget?.currency ?? 'USD');
  }
  const mutation = useMutation<string, ServiceError, 'save' | 'remove'>({
    mutationFn: async (action) => {
      if (!budgets || !group) throw new ServiceError('unavailable');
      if (action === 'remove') {
        await budgets.remove(group.id);
        return 'Spending limit removed from ' + group.name + '.';
      }
      const value = Number(limit);
      if (!limit.trim() || !Number.isFinite(value) || value < 0)
        throw new ServiceError('validation', 'Enter a limit of 0 or more.');
      const saved = await budgets.set(group.id, value, currency.trim().toUpperCase());
      return (
        'Monthly limit for ' + group.name + ' set to ' + budgetLabel(saved).split(' of ')[1] + '.'
      );
    },
    onSuccess: (message) => onDone(message),
    onError: (failure) => setError(failure),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    mutation.mutate('save');
  };
  return (
    <Dialog
      open={group !== null}
      title={'Spending limit' + (group ? ' for ' + group.name : '')}
      description="AI answers for this group's members stop for the rest of the month once the limit is reached. Months follow UTC."
      onClose={onClose}
      busy={mutation.isPending}
      className="access-editor-dialog"
    >
      <form onSubmit={submit} className="access-editor-form" autoComplete="off">
        <div data-dialog-scroll>
          {budget && <p className="muted">Spent this month: {budgetLabel(budget)}.</p>}
          <LimitFields
            limit={limit}
            currency={currency}
            onLimit={setLimit}
            onCurrency={(value) => setCurrency(value.toUpperCase())}
          />
          {error && <ServiceFailure error={error} />}
        </div>
        <div className="page-actions">
          <Button type="button" variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          {budget && (
            <Button
              type="button"
              variant="danger"
              onClick={() => mutation.mutate('remove')}
              disabled={mutation.isPending}
            >
              Remove limit
            </Button>
          )}
          <Button type="submit" variant="primary" busy={mutation.isPending}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** The amount and currency inputs. */
function LimitFields({
  limit,
  currency,
  onLimit,
  onCurrency,
}: {
  limit: string;
  currency: string;
  onLimit: (value: string) => void;
  onCurrency: (value: string) => void;
}) {
  return (
    <>
      <label className="form-field">
        Monthly limit
        <input
          required
          autoFocus
          type="number"
          inputMode="decimal"
          min={0}
          step="0.01"
          value={limit}
          onChange={(event) => onLimit(event.target.value)}
        />
      </label>
      <label className="form-field">
        Currency
        <input
          required
          maxLength={3}
          pattern="[A-Za-z]{3}"
          title="A three-letter currency code, such as USD"
          value={currency}
          onChange={(event) => onCurrency(event.target.value)}
        />
      </label>
    </>
  );
}
