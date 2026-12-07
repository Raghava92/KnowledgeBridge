import { useEffect, useRef, useState } from 'react';
import { saveText } from '../../components/ui/download';
import { Button } from '../../components/primitives';
import {
  Copy20Regular,
  ArrowDownload20Regular,
  Print20Regular,
  Checkmark20Regular,
} from '../../components/ui/appIcons';

const save = (name: string, text: string) => saveText(name, text);

/**
 * The new backup codes, shown once, inside the Backup codes section. They exist nowhere else: the server keeps only salted
 * hashes. The panel says where to keep them, because a code in the same place as the password manager would be lost with it.
 */
export function BackupCodesPanel({
  codes,
  replaced,
  onDone,
}: {
  codes: string[];
  replaced: boolean;
  onDone: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, []);
  const text =
    'KnowledgeBridge backup codes\nEach code works once. Keep this file somewhere safe and separate from your password manager.\n\n' +
    codes.join('\n') +
    '\n';
  async function copy() {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <section ref={panel} className="backup-codes" aria-labelledby="new-codes-heading" role="alert">
      <h4 id="new-codes-heading">Your new backup codes</h4>
      <p>
        <strong>
          {replaced
            ? 'Your old codes were deleted. Save these new ones now.'
            : 'Save these codes now.'}
        </strong>{' '}
        They are shown only once.
      </p>
      <ol className="backup-code-grid">
        {codes.map((code) => (
          <li key={code}>
            <code>{code}</code>
          </li>
        ))}
      </ol>
      <div className="security-actions">
        <Button
          variant="secondary"
          onClick={() => {
            void copy();
          }}
        >
          {copied ? (
            <Checkmark20Regular aria-hidden="true" />
          ) : (
            <Copy20Regular aria-hidden="true" />
          )}
          {copied ? 'Copied' : 'Copy codes'}
        </Button>
        <Button variant="secondary" onClick={() => save('knowledgebridge-backup-codes.txt', text)}>
          <ArrowDownload20Regular aria-hidden="true" />
          Download .txt
        </Button>
        <Button variant="secondary" onClick={() => window.print()}>
          <Print20Regular aria-hidden="true" />
          Print
        </Button>
      </div>
      <details className="sec-details">
        <summary>Where to keep them</summary>
        <ul>
          <li>
            Best: print them and keep the paper somewhere safe (a locked drawer or safe), away from
            your computer.
          </li>
          <li>
            Or save them in an encrypted place that does <em>not</em> depend on the password manager
            you may lose: a different password manager, an encrypted vault your company provides, or
            an encrypted USB drive.
          </li>
          <li>
            Do not keep them in plain-text notes, email, chat or a screenshot, and do not share
            them. Someone with a code and your email address can recover your account.
          </li>
        </ul>
      </details>
      <div className="security-actions">
        <Button onClick={onDone}>I have saved them</Button>
      </div>
    </section>
  );
}
