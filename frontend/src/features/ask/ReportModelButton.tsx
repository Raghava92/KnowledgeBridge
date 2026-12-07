import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Flag20Regular } from '../../components/ui/appIcons';
import { useServices } from '../../services/ServicesProvider';
import type { ModelReport, ModelReportInput } from '../../services/modelReportService';
import { ServiceError } from '../../services/errors';
import { Button } from '../../components/primitives';
import { Dialog } from '../../components/primitives';
import { Select } from '../../components/ui/Select';
import { ServiceFailure } from '../../components/ui/ServiceFailure';

export function ReportModelButton({
  turnId,
  modelId,
  requestId,
  question,
  response,
}: {
  turnId: string;
  modelId: string | undefined;
  requestId?: string | undefined;
  question: string;
  response: string;
}) {
  const { modelReports } = useServices();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<ModelReportInput['category']>('incorrect-answer');
  const [comment, setComment] = useState('');
  const [sent, setSent] = useState(false);
  const save = useMutation<ModelReport, ServiceError, ModelReportInput>({
    mutationFn: (input) =>
      modelReports
        ? modelReports.submit(input)
        : Promise.reject(new ServiceError('unavailable', 'Chat reporting is not connected.')),
    onSuccess: async () => {
      setOpen(false);
      setSent(true);
      await client.invalidateQueries({ queryKey: ['model-reports'] });
    },
    retry: false,
  });
  return (
    <>
      <Button
        iconOnly
        variant="ghost"
        title={modelReports ? 'Report an answer issue' : 'Reporting requires a backend adapter'}
        aria-label="Report chat issue"
        disabled={!modelReports || save.isPending}
        onClick={() => {
          save.reset();
          setComment('');
          setOpen(true);
        }}
      >
        <Flag20Regular aria-hidden="true" />
      </Button>
      {sent && (
        <span className="muted" role="status">
          Report submitted for review.
        </span>
      )}
      <Dialog
        open={open}
        busy={save.isPending}
        title="Report an answer issue"
        description="Tell an administrator what looks wrong."
        onClose={() => {
          if (!save.isPending) setOpen(false);
        }}
      >
        <form
          className="login-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (comment.trim() && !save.isPending)
              save.mutate({
                turnId,
                ...(requestId ? { requestId } : {}),
                modelId: modelId ?? null,
                question: question.slice(0, 20000),
                response: response.slice(0, 100000),
                category,
                comment: comment.trim(),
              });
          }}
        >
          <Select
            label="Issue category"
            disabled={save.isPending}
            value={category}
            options={[
              { value: 'incorrect-answer', label: 'Incorrect answer' },
              { value: 'unsupported-citation', label: 'Unsupported citation' },
              { value: 'outdated-information', label: 'Outdated information' },
              { value: 'other', label: 'Other concern' },
            ]}
            onChange={(value) => {
              if (
                value === 'incorrect-answer' ||
                value === 'unsupported-citation' ||
                value === 'outdated-information' ||
                value === 'other'
              )
                setCategory(value);
            }}
          />
          <label className="form-field">
            What should be reviewed?
            <textarea
              required
              maxLength={2000}
              value={comment}
              disabled={save.isPending}
              onChange={(event) => setComment(event.target.value)}
            />
          </label>
          <p className="muted">
            Administrators see the question, the answer and your comment. Do not include passwords
            or private data.
          </p>
          {save.error && <ServiceFailure error={save.error} />}
          <div className="dialog-actions">
            <Button variant="secondary" disabled={save.isPending} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" busy={save.isPending} disabled={!comment.trim()}>
              Submit report
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
