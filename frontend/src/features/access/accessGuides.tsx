import { DemoRow, DemoTarget } from '../../components/ui/TabGuide';
import type { Guide } from '../../components/ui/TabGuide';

/** "What's this?" for each Access tab, each with a demo on sample data. */
export const accessGuides: Record<string, Guide> = {
  people: {
    title: 'People',
    summary: 'People lists every account with its role, groups and status.',
    points: [
      'Admins manage knowledge, people and settings. Members ask questions and keep their own collections.',
      'Everyone reads the shared group. Other groups are readable by their members only.',
      'Freeze signs a person out everywhere and blocks every sign-in until the account is unfrozen.',
      'Reset sign-in removes second-step methods and passkeys; the person sets them up again at the next sign-in.',
      'Removed accounts stay in Trash and can be restored.',
    ],
    done: 'The account is ready. The person can sign in now.',
    steps: [
      {
        hint: 'Select Add person.',
        screen: (next) => (
          <>
            <div className="demo-bar">
              <span>2 people</span>
              <DemoTarget onClick={next}>Add person</DemoTarget>
            </div>
            <ul className="demo-list">
              <DemoRow title="Ana Ruiz" meta="ana@example.com · Admin" status="Active" />
              <DemoRow title="Tom Lee" meta="tom@example.com · Member" status="Active" />
            </ul>
          </>
        ),
      },
      {
        hint: 'Enter the name and email, choose a role and groups, then create the account.',
        screen: (next) => (
          <div className="demo-form">
            <label>
              Name<span className="demo-input">Priya Shah</span>
            </label>
            <label>
              Email<span className="demo-input">priya@example.com</span>
            </label>
            <label>
              Groups<span className="demo-input">HR Team</span>
            </label>
            <div className="demo-actions">
              <span className="demo-ghost">Cancel</span>
              <DemoTarget onClick={next}>Create account</DemoTarget>
            </div>
          </div>
        ),
      },
      {
        hint: 'Created.',
        screen: () => (
          <ul className="demo-list">
            <DemoRow
              title="Priya Shah"
              meta="priya@example.com · Member · HR Team"
              status="Active"
            />
            <DemoRow title="Ana Ruiz" meta="ana@example.com · Admin" status="Active" />
          </ul>
        ),
      },
    ],
  },
  groups: {
    title: 'Groups',
    summary: 'Groups decide who can read which knowledge.',
    points: [
      'Everyone reads the shared group. Other groups are readable by their members only.',
      'Each group has its own search index, ready about a minute after the group is created.',
      'Setup failed means the index could not be prepared. Choose Retry setup in the group’s actions.',
      'Moving a group to Trash removes access until it is restored. Only an empty group can be deleted permanently.',
    ],
    done: 'The group is ready. Add people and knowledge to it.',
    steps: [
      {
        hint: 'Select Add group.',
        screen: (next) => (
          <>
            <div className="demo-bar">
              <span>2 groups</span>
              <DemoTarget onClick={next}>Add group</DemoTarget>
            </div>
            <ul className="demo-list">
              <DemoRow title="Company" meta="kb-all · shared by everyone" status="Ready" />
              <DemoRow title="Engineering" meta="engineering · 12 people" status="Ready" />
            </ul>
          </>
        ),
      },
      {
        hint: 'Name the group and create it.',
        screen: (next) => (
          <div className="demo-form">
            <label>
              Name<span className="demo-input">HR Team</span>
            </label>
            <label>
              Description<span className="demo-input">Policies, benefits and payroll</span>
            </label>
            <div className="demo-actions">
              <span className="demo-ghost">Cancel</span>
              <DemoTarget onClick={next}>Create group</DemoTarget>
            </div>
          </div>
        ),
      },
      {
        hint: 'The search index is prepared in the background.',
        screen: (next) => (
          <ul className="demo-list">
            <DemoRow
              title="HR Team"
              meta="hr-team · 0 people"
              status="Preparing"
              action={<DemoTarget onClick={next}>Refresh</DemoTarget>}
            />
          </ul>
        ),
      },
      {
        hint: 'Ready.',
        screen: () => (
          <ul className="demo-list">
            <DemoRow title="HR Team" meta="hr-team · 0 people" status="Ready" />
          </ul>
        ),
      },
    ],
  },
  domains: {
    title: 'Domains',
    summary: 'Allowed email domains let colleagues join without an invitation.',
    points: [
      'People from an allowed domain sign in with a one-time code sent to their email.',
      'They join as members of the groups chosen for the domain, and always of the shared group.',
      'Changes apply to people who join afterwards. People who already joined keep their accounts.',
      'Frozen or deleted accounts are never recreated.',
      'Anyone can create an account opens sign-up to every email address, as members.',
    ],
    done: 'Colleagues from example.com can now join with an email code.',
    steps: [
      {
        hint: 'Select Add domain.',
        screen: (next) => (
          <>
            <div className="demo-bar">
              <span>No domains</span>
              <DemoTarget onClick={next}>Add domain</DemoTarget>
            </div>
          </>
        ),
      },
      {
        hint: 'Enter the domain and choose the groups its people join.',
        screen: (next) => (
          <div className="demo-form">
            <label>
              Domain<span className="demo-input">example.com</span>
            </label>
            <label>
              Groups on joining<span className="demo-input">Engineering, HR Team</span>
            </label>
            <div className="demo-actions">
              <span className="demo-ghost">Cancel</span>
              <DemoTarget onClick={next}>Add domain</DemoTarget>
            </div>
          </div>
        ),
      },
      {
        hint: 'Added.',
        screen: () => (
          <ul className="demo-list">
            <DemoRow title="@example.com" meta="Engineering, HR Team · 0 joined" status="Allowed" />
          </ul>
        ),
      },
    ],
  },
  sso: {
    title: 'Single sign-on',
    summary: 'Single sign-on lets people sign in with Google, Microsoft or Okta.',
    points: [
      'It works for existing accounts and allowed domains.',
      'To set up a provider, register the redirect URI in its console, then enter the client ID and secret.',
      'A provider appears on the sign-in page once it is set up and switched on.',
      'Second-step sign-in rules still apply after single sign-on.',
    ],
    done: 'Sign in with Microsoft now appears on the sign-in page.',
    steps: [
      {
        hint: 'Switch Microsoft on to set it up.',
        screen: (next) => (
          <ul className="demo-list">
            <DemoRow
              title="Microsoft"
              meta="Not set up"
              status="Off"
              action={<DemoTarget onClick={next}>Switch on</DemoTarget>}
            />
            <DemoRow title="Google" meta="Client ID 1234.apps.googleusercontent.com" status="On" />
          </ul>
        ),
      },
      {
        hint: 'Copy the redirect URI into the Entra admin center, then paste the client ID, secret and tenant ID.',
        screen: (next) => (
          <div className="demo-form">
            <label>
              Redirect URI
              <span className="demo-input">https://kb.example.com/login/oauth2/code/microsoft</span>
            </label>
            <label>
              Client ID<span className="demo-input">6f1c…a92e</span>
            </label>
            <div className="demo-actions">
              <span className="demo-ghost">Cancel</span>
              <DemoTarget onClick={next}>Save and switch on</DemoTarget>
            </div>
          </div>
        ),
      },
      {
        hint: 'Saved.',
        screen: () => (
          <ul className="demo-list">
            <DemoRow title="Microsoft" meta="Shown on the sign-in page" status="On" />
            <DemoRow title="Google" meta="Shown on the sign-in page" status="On" />
          </ul>
        ),
      },
    ],
  },
};
