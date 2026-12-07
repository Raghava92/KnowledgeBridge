import { DemoRow, DemoTarget } from '../../components/ui/TabGuide';
import type { Guide } from '../../components/ui/TabGuide';
import {
  classificationHints,
  classificationLabels,
  classificationLevels,
} from '../../domain/privacy';

/** "What's this?" for the Duplicates tab and the three Privacy sections, each with a demo on sample data. */
export const knowledgeGuides: Record<string, Guide> = {
  duplicates: {
    title: 'Duplicates',
    summary:
      'Duplicates lists documents with identical or near-identical text, so one copy can be kept.',
    points: [
      'Each document is compared with the others after it is processed.',
      'Spacing and capitalization are ignored.',
      'Near duplicates differ by only a few words, often two versions of one document.',
      'Nothing is removed without your choice. Copies move to Trash and can be restored.',
    ],
    done: 'One copy remains. The other is in Trash and no longer appears in answers.',
    steps: [
      {
        hint: 'Two documents have the same text. Select Keep this one on the copy to keep.',
        screen: (next) => (
          <ul className="demo-list">
            <DemoRow
              title="Travel policy.pdf"
              meta="Finance · added 12 March"
              status="Same text"
              action={<DemoTarget onClick={next}>Keep this one</DemoTarget>}
            />
            <DemoRow
              title="Travel policy (copy).pdf"
              meta="Finance · added 3 April"
              status="Same text"
            />
          </ul>
        ),
      },
      {
        hint: 'Confirm to move the other copy to Trash.',
        screen: (next) => (
          <div className="demo-form">
            <p className="demo-excerpt">Keep “Travel policy.pdf” and move the other 1 to Trash?</p>
            <div className="demo-actions">
              <span className="demo-ghost">Cancel</span>
              <DemoTarget onClick={next} danger>
                Move to Trash
              </DemoTarget>
            </div>
          </div>
        ),
      },
      {
        hint: 'Done.',
        screen: () => (
          <ul className="demo-list">
            <DemoRow title="Travel policy.pdf" meta="Finance · added 12 March" status="Kept" />
          </ul>
        ),
      },
    ],
  },
  sensitivity: {
    title: 'Sensitivity',
    summary: 'Each knowledge item has a sensitivity level that decides which models may read it.',
    points: classificationLevels.map(
      (level) => classificationLabels[level] + ': ' + classificationHints[level],
    ),
    done: 'The new level applies from the next question.',
    steps: [
      {
        hint: 'Find the item and open its sensitivity list.',
        screen: (next) => (
          <ul className="demo-list">
            <DemoRow
              title="Salary bands 2026"
              meta="hr-team"
              status="Internal"
              action={<DemoTarget onClick={next}>Change</DemoTarget>}
            />
          </ul>
        ),
      },
      {
        hint: 'Choose Restricted to keep it away from external providers.',
        screen: (next) => (
          <div className="demo-form">
            <div className="demo-actions">
              <span className="demo-ghost">Public</span>
              <span className="demo-ghost">Internal</span>
              <span className="demo-ghost">Confidential</span>
              <DemoTarget onClick={next}>Restricted</DemoTarget>
            </div>
          </div>
        ),
      },
      {
        hint: 'Saved.',
        screen: () => (
          <ul className="demo-list">
            <DemoRow title="Salary bands 2026" meta="hr-team" status="Restricted" />
          </ul>
        ),
      },
    ],
  },
  models: {
    title: 'Models',
    summary: 'Model access decides which knowledge may be sent to each model.',
    points: [
      'Self-hosted models can read all knowledge.',
      'An external provider receives Confidential knowledge only when Zero data retention is on.',
      'Turn Zero data retention on only when the provider’s terms guarantee it.',
      'Restricted knowledge is never sent to an external provider.',
    ],
    done: 'Confidential knowledge can now be sent to this provider. Restricted knowledge still cannot.',
    steps: [
      {
        hint: 'The provider’s contract guarantees zero data retention. Turn the switch on.',
        screen: (next) => (
          <ul className="demo-list">
            <DemoRow
              title="GPT-5 mini"
              meta="External provider"
              status="Off"
              action={<DemoTarget onClick={next}>Turn on</DemoTarget>}
            />
            <DemoRow title="Llama 3.3 70B" meta="Self-hosted" status="Always allowed" />
          </ul>
        ),
      },
      {
        hint: 'Saved.',
        screen: () => (
          <ul className="demo-list">
            <DemoRow title="GPT-5 mini" meta="External provider" status="Zero retention" />
            <DemoRow title="Llama 3.3 70B" meta="Self-hosted" status="Always allowed" />
          </ul>
        ),
      },
    ],
  },
  people: {
    title: 'Personal data',
    summary: 'Export or erase the data stored about one person.',
    points: [
      'Export: profile, sign-in setup, groups, chats with answers, notes, saved answers, prompts, reminders, notifications, ' +
        'knowledge added, requests, reviews, reports, devices, monthly usage and recorded actions.',
      'Passwords, secrets, tokens, phone numbers and recovery addresses are never exported.',
      'Erase: deletes chats, notes, saved answers, prompts, reminders, notifications and devices, and anonymizes usage ' +
        'and report records. The account and company knowledge are kept.',
      'Both actions require your password and are recorded.',
    ],
    done: 'The file is saved to your device. Store it as securely as the data it holds.',
    steps: [
      {
        hint: 'Choose the person.',
        screen: (next) => (
          <ul className="demo-list">
            <DemoRow
              title="Priya Shah"
              meta="priya@example.com"
              status="Member"
              action={<DemoTarget onClick={next}>Choose</DemoTarget>}
            />
            <DemoRow title="Tom Lee" meta="tom@example.com" status="Member" />
          </ul>
        ),
      },
      {
        hint: 'Select Export to download their data as JSON.',
        screen: (next) => (
          <div className="demo-form">
            <label>
              Person<span className="demo-input">Priya Shah (priya@example.com)</span>
            </label>
            <div className="demo-actions">
              <span className="demo-ghost">Erase…</span>
              <DemoTarget onClick={next}>Export</DemoTarget>
            </div>
          </div>
        ),
      },
      {
        hint: 'Saved.',
        screen: () => (
          <div className="demo-form">
            <p className="demo-excerpt">
              personal-data-priya-shah.json · 14 chats · 6 notes · 3 devices
            </p>
          </div>
        ),
      },
    ],
  },
};
