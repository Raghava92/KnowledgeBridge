import { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/primitives';
import {
  Clipboard20Regular as Clipboard,
  ClipboardTextLtr20Regular as ClipboardList,
} from '../../components/ui/appIcons';

export function AnswerCopy({
  text,
  label,
  withSources = false,
}: {
  text: string;
  label: string;
  withSources?: boolean;
}) {
  const [status, setStatus] = useState<'idle' | 'copying' | 'copied' | 'failed'>('idle');
  const request = useRef(0);
  useEffect(() => {
    request.current += 1;
    setStatus('idle');
    return () => {
      request.current += 1;
    };
  }, [text]);
  async function copy() {
    const current = ++request.current;
    setStatus('copying');
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(text);
      if (current === request.current) setStatus('copied');
    } catch {
      if (current === request.current) setStatus('failed');
    }
  }
  return (
    <div className="copy-fallback">
      <div className="answer-tools">
        <Button
          iconOnly
          variant="ghost"
          aria-label={label}
          title={label}
          busy={status === 'copying'}
          onClick={() => {
            void copy();
          }}
        >
          {withSources ? <ClipboardList aria-hidden="true" /> : <Clipboard aria-hidden="true" />}
        </Button>
        <span role="status">{status === 'copied' ? 'Copied.' : ''}</span>
      </div>
      {status === 'failed' && (
        <>
          <p role="alert">Clipboard access failed. Select and copy the text below.</p>
          <textarea
            aria-label={label + ' text'}
            readOnly
            value={text}
            onFocus={(event) => event.currentTarget.select()}
          />
        </>
      )}
    </div>
  );
}
