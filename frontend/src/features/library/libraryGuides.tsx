import { DemoRow, DemoTarget } from '../../components/ui/TabGuide';
import type { Guide } from '../../components/ui/TabGuide';

/** What each tab is for, and a short guided demo with sample data that runs inside the page. */
export const libraryGuides: Record<string, Guide> = {
  requests: {
    title: 'Requests',
    summary:
      'Requests track knowledge that people need but cannot find. Anyone can submit one, and the assigned team adds the ' +
      'missing content.',
    done: 'That is the full request flow. The person who asked is notified when it is done.',
    steps: [
      {
        hint: 'Select New request to ask for information that is missing.',
        screen: (next) => (
          <>
            <div className="demo-bar">
              <span>2 requests</span>
              <DemoTarget onClick={next}>New request</DemoTarget>
            </div>
            <ul className="demo-list">
              <DemoRow
                title="Travel policy for contractors"
                meta="Asked by Priya · 2 days ago"
                status="Open"
              />
              <DemoRow title="Q4 pricing sheet" meta="Asked by Tom · last week" status="Done" />
            </ul>
          </>
        ),
      },
      {
        hint: 'Describe what you need and choose the team that owns it, then submit.',
        screen: (next) => (
          <div className="demo-form">
            <label>
              What do you need?<span className="demo-input">Parental leave policy for Canada</span>
            </label>
            <label>
              Assign to<span className="demo-input">People team</span>
            </label>
            <div className="demo-actions">
              <span className="demo-ghost">Cancel</span>
              <DemoTarget onClick={next}>Submit request</DemoTarget>
            </div>
          </div>
        ),
      },
      {
        hint: 'Once the document is added to Knowledge, the owner marks the request as done.',
        screen: (next) => (
          <ul className="demo-list">
            <DemoRow
              title="Parental leave policy for Canada"
              meta="Assigned to People team · just now"
              status="Open"
              action={<DemoTarget onClick={next}>Mark done</DemoTarget>}
            />
            <DemoRow
              title="Travel policy for contractors"
              meta="Asked by Priya · 2 days ago"
              status="Open"
            />
          </ul>
        ),
      },
      {
        hint: 'The request is closed.',
        screen: () => (
          <ul className="demo-list">
            <DemoRow
              title="Parental leave policy for Canada"
              meta="Completed by People team · just now"
              status="Done"
            />
            <DemoRow
              title="Travel policy for contractors"
              meta="Asked by Priya · 2 days ago"
              status="Open"
            />
          </ul>
        ),
      },
    ],
  },
  reviews: {
    title: 'Reviews',
    summary:
      'Reviews keep knowledge accurate. When an item reaches its review date, its owner confirms it, updates it or ' +
      'retires it.',
    done: 'That is a complete review. The item is scheduled for its next check.',
    steps: [
      {
        hint: 'Items appear here when their review date arrives. Select Review to check one.',
        screen: (next) => (
          <ul className="demo-list">
            <DemoRow
              title="Travel policy"
              meta="Owner: Finance · due today"
              status="Due"
              action={<DemoTarget onClick={next}>Review</DemoTarget>}
            />
            <DemoRow
              title="Security standard"
              meta="Owner: IT · due in 20 days"
              status="Scheduled"
            />
          </ul>
        ),
      },
      {
        hint: 'Read the content, then choose an outcome. Select Still accurate.',
        screen: (next) => (
          <div className="demo-form">
            <p className="demo-excerpt">
              “Employees book travel through the travel portal at least 14 days before departure…”
            </p>
            <div className="demo-actions">
              <span className="demo-ghost">Retire</span>
              <span className="demo-ghost">Needs update</span>
              <DemoTarget onClick={next}>Still accurate</DemoTarget>
            </div>
          </div>
        ),
      },
      {
        hint: 'The review is recorded.',
        screen: () => (
          <ul className="demo-list">
            <DemoRow
              title="Travel policy"
              meta="Reviewed today · next review in 6 months"
              status="Reviewed"
            />
            <DemoRow
              title="Security standard"
              meta="Owner: IT · due in 20 days"
              status="Scheduled"
            />
          </ul>
        ),
      },
    ],
  },
  reports: {
    title: 'Reports',
    summary:
      'Reports list answers that people flagged as incorrect, unclear or unsafe. Administrators review each one and ' +
      'correct the source if needed.',
    done: 'That is the full report flow. Fixing the source improves every future answer.',
    steps: [
      {
        hint: 'Flagged answers appear here. Select Open to review one.',
        screen: (next) => (
          <ul className="demo-list">
            <DemoRow
              title="“How many leave days do I get?”"
              meta="Flagged by Sam · incorrect figure"
              status="New"
              action={<DemoTarget onClick={next}>Open</DemoTarget>}
            />
          </ul>
        ),
      },
      {
        hint: 'Check the passages the answer quoted. Select View sources.',
        screen: (next) => (
          <div className="demo-form">
            <p className="demo-excerpt">
              <strong>Answer:</strong> Employees get 20 days of annual leave.
            </p>
            <p className="demo-excerpt">
              <strong>Reason:</strong> The handbook says 25 days.
            </p>
            <div className="demo-actions">
              <DemoTarget onClick={next}>View sources</DemoTarget>
            </div>
          </div>
        ),
      },
      {
        hint: 'The quoted passage came from an outdated file. After correcting it, select Resolve.',
        screen: (next) => (
          <div className="demo-form">
            <p className="demo-excerpt">
              <mark>“Full-time employees receive 20 days…”</mark> leave-policy-2025.pdf (older
              version)
            </p>
            <div className="demo-actions">
              <span className="demo-ghost">Dismiss</span>
              <DemoTarget onClick={next}>Resolve</DemoTarget>
            </div>
          </div>
        ),
      },
      {
        hint: 'The report is resolved.',
        screen: () => (
          <ul className="demo-list">
            <DemoRow
              title="“How many leave days do I get?”"
              meta="Resolved by Admin · source updated"
              status="Resolved"
            />
          </ul>
        ),
      },
    ],
  },
};
