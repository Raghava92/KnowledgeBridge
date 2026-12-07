import { DemoRow, DemoTarget } from '../../components/ui/TabGuide';
import type { Guide } from '../../components/ui/TabGuide';

/** "What's this?" for each tab of the Plugins page, each with a short demo on sample data. */
export const pluginGuides: Record<'plugins' | 'channels' | 'connectors' | 'developers', Guide> = {
  plugins: {
    title: 'Plugins',
    summary: 'Plugins bring knowledge in from the tools your company already uses.',
    points: [
      'Added plugins are listed first. Each has the same actions menu: Configure, Sync now, Sync history, Change icon and Trash.',
      'Available to add lists ready templates. Fill in your site and key, and they work like any plugin.',
      'Everything a plugin brings in goes to the access group you choose, so people only see what they may read.',
    ],
    done: 'Asana tasks is added. It syncs on its schedule, and people can ask with it.',
    steps: [
      {
        hint: 'Find the template under Available to add and select Add.',
        screen: (next) => (
          <ul className="demo-list">
            <DemoRow
              title="Asana tasks"
              meta="Tasks from one project"
              status="Available"
              action={<DemoTarget onClick={next}>Add</DemoTarget>}
            />
          </ul>
        ),
      },
      {
        hint: 'Fill in the project id and the key, then add it.',
        screen: (next) => (
          <div className="demo-form">
            <p className="demo-excerpt">Project id: 1200345 · Token: saved</p>
            <div className="demo-actions">
              <span className="demo-ghost">Cancel</span>
              <DemoTarget onClick={next}>Add plugin</DemoTarget>
            </div>
          </div>
        ),
      },
      {
        hint: 'Done.',
        screen: () => (
          <ul className="demo-list">
            <DemoRow title="Asana tasks" meta="Synced just now" status="Ready" />
          </ul>
        ),
      },
    ],
  },
  channels: {
    title: 'Channels',
    summary: 'Channels are other places you can use KnowledgeBridge from, with your own access.',
    points: [
      'Chat apps: ask from Slack with /kb, or mention @KnowledgeBridge in Microsoft Teams.',
      'Notifications: get your reminders and alerts in Slack or a Teams chat as well.',
      'Tools: run a tool from a connected system. Tools that change data wait for an administrator.',
    ],
    done: 'Slack is linked. Type /kb and a question in any channel.',
    steps: [
      {
        hint: 'In Slack, send “link” to KnowledgeBridge. It replies with a code.',
        screen: (next) => (
          <ul className="demo-list">
            <DemoRow
              title="KnowledgeBridge"
              meta="Your link code is ABCD-2345"
              status="Slack"
              action={<DemoTarget onClick={next}>Copy code</DemoTarget>}
            />
          </ul>
        ),
      },
      {
        hint: 'Enter the code under Chat apps and select Link.',
        screen: (next) => (
          <div className="demo-form">
            <p className="demo-excerpt">Link code: ABCD-2345</p>
            <div className="demo-actions">
              <DemoTarget onClick={next}>Link</DemoTarget>
            </div>
          </div>
        ),
      },
      {
        hint: 'Done.',
        screen: () => (
          <ul className="demo-list">
            <DemoRow title="Slack" meta="Linked as ana" status="Linked" />
          </ul>
        ),
      },
    ],
  },
  connectors: {
    title: 'Connectors',
    summary:
      'Connectors are the low-level readers behind plugins. Most of the time the Plugins tab is all you need.',
    points: [
      'Built-in: what each built-in plugin reads and how it signs in, with a test of your own connection.',
      'REST / JSON: readers for any JSON list API. Templates on the Plugins tab create these for you.',
      'MCP servers: systems whose tools people can run, limited to the tools and groups you allow.',
      'Approvals: tool calls that change data wait here until you approve or reject them.',
    ],
    done: 'The server answered. Allow the tools people should use, and they appear under Channels › Tools.',
    steps: [
      {
        hint: 'Add the MCP server with its address and token, then select Test.',
        screen: (next) => (
          <ul className="demo-list">
            <DemoRow
              title="tickets"
              meta="mcp.example.com · 0 tools allowed"
              status="Not tested"
              action={<DemoTarget onClick={next}>Test</DemoTarget>}
            />
          </ul>
        ),
      },
      {
        hint: 'Done.',
        screen: () => (
          <ul className="demo-list">
            <DemoRow title="tickets" meta="search_tickets, create_ticket" status="Working" />
          </ul>
        ),
      },
    ],
  },
  developers: {
    title: 'Developers',
    summary:
      'Developers is for other apps and AI assistants that use your knowledge through the API.',
    points: [
      'Overview: whether the REST API and MCP server are on, and how to make a first call.',
      'Access tokens: each token acts as you and reads only what you can read.',
      'REST API, SDKs and MCP: addresses, endpoints and copy-ready samples for this server.',
    ],
    done: 'The token works. Store it in KB_TOKEN and use the samples.',
    steps: [
      {
        hint: 'Name a token after the app that will use it, and create it.',
        screen: (next) => (
          <div className="demo-form">
            <p className="demo-excerpt">Token name: Sales assistant · Valid for 90 days</p>
            <div className="demo-actions">
              <DemoTarget onClick={next}>Create token</DemoTarget>
            </div>
          </div>
        ),
      },
      {
        hint: 'Copy it now, then select Test.',
        screen: (next) => (
          <ul className="demo-list">
            <DemoRow
              title="Sales assistant"
              meta="kbp_7Hq… · shown once"
              status="Active"
              action={<DemoTarget onClick={next}>Test</DemoTarget>}
            />
          </ul>
        ),
      },
      {
        hint: 'Done.',
        screen: () => (
          <ul className="demo-list">
            <DemoRow title="Sales assistant" meta="Signed in as you" status="Works" />
          </ul>
        ),
      },
    ],
  },
};
