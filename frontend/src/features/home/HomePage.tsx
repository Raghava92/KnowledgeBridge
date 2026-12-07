import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight20Regular } from '../../components/ui/appIcons';
import { Brand } from '../../components/ui/Brand';
import { Button } from '../../components/primitives';
import { ThemeToggle } from '../../components/layout/ThemeToggle';
import { useTheme } from '../../app/ThemeProvider';
import { themeCatalog } from '../../domain/themes';
import { useSession } from '../auth/SessionProvider';
import { HomeIcon } from './HomeIcons';
import { IntegrationLogoMark } from './IntegrationLogoMark';
import type { HomeIconKind } from './HomeIcons';
import { KnowledgeIllustration } from './KnowledgeIllustration';
import { ProductWalkthrough } from './ProductWalkthrough';
import { HeaderLinks } from './HeaderLinks';
import './home.css';

const stories = {
  answers: {
    label: 'Answers',
    title: 'Plain-language questions',
    text: 'Type a question the way you would ask a colleague. KnowledgeBridge answers from your documents in seconds.',
    kind: 'flow' as const,
  },
  evidence: {
    label: 'Evidence',
    title: 'Source evidence',
    text: 'Open the cited passage to verify any answer. When your knowledge has no answer, KnowledgeBridge says so instead of guessing.',
    kind: 'evidence' as const,
  },
  teams: {
    label: 'Teamwork',
    title: 'Knowledge upkeep',
    text: 'Turn unanswered questions into requests, schedule reviews and route gaps to the people who own them.',
    kind: 'gaps' as const,
  },
};
const proof: Array<{ icon: HomeIconKind; title: string; text: string }> = [
  {
    icon: 'search',
    title: 'Cited answers',
    text: 'Every answer links to the document it came from.',
  },
  {
    icon: 'shield',
    title: 'Permission-aware',
    text: 'People see only the knowledge their groups can access.',
  },
  {
    icon: 'chat',
    title: 'Approved models',
    text: 'Hosted and self-hosted models, approved by your administrators.',
  },
  {
    icon: 'lock',
    title: 'Strong authentication',
    text: 'Passkeys, authenticator apps and recovery codes.',
  },
];
const steps = [
  {
    icon: 'doc' as const,
    title: 'Knowledge upload',
    text: 'Upload files or connect tools such as Confluence, Google Drive and Slack, then choose who can read each folder.',
  },
  {
    icon: 'search' as const,
    title: 'Questions',
    text: 'Get a concise answer with the supporting passages shown beside it.',
  },
  {
    icon: 'check' as const,
    title: 'Continuous review',
    text: 'Verify sources, flag incorrect answers and assign missing knowledge to its owner.',
  },
];
const extras = [
  {
    icon: 'spark' as const,
    title: 'Faster repeat answers',
    text: 'Repeated questions are answered from a verified saved copy. A fresh search is always one click away.',
  },
  {
    icon: 'key' as const,
    title: 'Secure sign-in',
    text: 'Password or email code, followed by a passkey or authenticator app. Backup codes and a recovery address prevent lockouts.',
  },
  {
    icon: 'shield' as const,
    title: 'Central administration',
    text: 'Manage people, groups, models and plugins in one place, with a complete activity log.',
  },
];
// What KnowledgeBridge connects to, as the README and the Plugins and AI models pages list them. Names only, no logos.
const integrations = [
  {
    title: 'Knowledge sources',
    text: "Plugins bring in knowledge with each person's own access, so nobody sees more than in the original tool.",
    items: [
      'Confluence',
      'Jira',
      'GitHub',
      'Google Drive',
      'Gmail',
      'Microsoft Teams',
      'Outlook',
      'OneDrive',
      'SharePoint',
      'Slack',
      'Notion (MCP)',
      'Linear (MCP)',
      'Any REST API',
    ],
  },
  {
    title: 'AI providers',
    text: 'Administrators approve the models; usage, speed and cost are measured for every request.',
    items: [
      'OpenAI-compatible',
      'Anthropic',
      'Google Gemini',
      'OpenRouter',
      'Hugging Face',
      'Ollama',
      'Local models',
    ],
  },
];

export function HomePage() {
  const { user } = useSession();
  const { resolvedTheme } = useTheme();
  const [story, setStory] = useState<keyof typeof stories>('answers');
  const current = stories[story];
  const destination = user ? '/' : '/login';
  useEffect(() => {
    document.title = 'KnowledgeBridge · Cited answers from your company knowledge';
  }, []);
  return (
    <div className="home-page public-page" data-public-mode={themeCatalog[resolvedTheme].mode}>
      <a className="skip-link" href="#home-content">
        Skip to content
      </a>
      <header className="home-header">
        <Link className="home-brand" to="/home" aria-label="KnowledgeBridge home">
          <Brand />
        </Link>
        <nav className="home-nav" aria-label="Homepage navigation">
          <a href="#home-product">Product</a>
          <a href="#home-steps">Setup</a>
          <a href="#home-features">Features</a>
          <a href="#home-integrations">Integrations</a>
        </nav>
        <div className="home-header-actions">
          <HeaderLinks />
          <Link className="button button-secondary" to={destination}>
            {user ? 'Open workspace' : 'Sign in'}
          </Link>
          <ThemeToggle showError />
        </div>
      </header>
      <main id="home-content" tabIndex={-1}>
        <section className="home-hero" aria-labelledby="home-title">
          <div className="home-hero-copy">
            <h1 id="home-title">
              Ask your company knowledge.
              <br />
              <em>Every answer, cited.</em>
            </h1>
            <p className="home-lead">
              KnowledgeBridge answers questions from your documents, notes and connected tools, and
              shows the source for each answer. People see only what they are allowed to read.
            </p>
            <div className="home-actions">
              <Link className="button button-primary" to={destination}>
                {user ? 'Open your workspace' : 'Get started'}{' '}
                <ArrowRight20Regular aria-hidden="true" />
              </Link>
              <a className="button button-secondary" href="#home-walkthrough">
                Try the walkthrough
              </a>
            </div>
          </div>
          <ProductWalkthrough />
        </section>

        <section className="home-proof-strip" aria-label="Highlights">
          {proof.map((item) => (
            <article key={item.title}>
              <HomeIcon kind={item.icon} size={48} />
              <h3>{item.title}</h3>
              <p>{item.text}</p>
            </article>
          ))}
        </section>
        <section className="home-product" id="home-product" aria-labelledby="home-product-title">
          <p className="home-eyebrow">Product</p>
          <h2 id="home-product-title">Product overview</h2>
          <div className="pivot-tabs home-story-tabs" role="group" aria-label="Capabilities">
            {(Object.keys(stories) as Array<keyof typeof stories>).map((key) => (
              <Button
                key={key}
                variant="ghost"
                aria-pressed={story === key}
                onClick={() => setStory(key)}
              >
                {stories[key].label}
              </Button>
            ))}
          </div>
          <div className="home-story">
            <div className="home-story-visual">
              <KnowledgeIllustration kind={current.kind} />
            </div>
            <div className="home-story-copy">
              <h3>{current.title}</h3>
              <p>{current.text}</p>
              <Link to={destination}>
                Try KnowledgeBridge <ArrowRight20Regular aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>
        <section className="home-steps" id="home-steps" aria-labelledby="home-steps-title">
          <p className="home-eyebrow">Setup</p>
          <h2 id="home-steps-title">Getting started</h2>
          <ol>
            {steps.map((step, index) => (
              <li key={step.title}>
                <span className="home-step-number">{index + 1}</span>
                <HomeIcon kind={step.icon} size={44} />
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </li>
            ))}
          </ol>
        </section>
        <section className="home-features" id="home-features" aria-labelledby="home-features-title">
          <div className="home-section-mood">
            <HomeIcon kind="bolt" />
          </div>
          <h2 id="home-features-title">Key features</h2>
          <div className="home-feature-grid">
            <article className="home-feature">
              <div className="home-feature-art">
                <KnowledgeIllustration kind="library" />
              </div>
              <h3>Verifiable answers</h3>
              <p>Each answer links to the exact passages it is based on.</p>
            </article>
            <article className="home-feature">
              <div className="home-feature-art">
                <KnowledgeIllustration kind="models" />
              </div>
              <h3>Model choice</h3>
              <p>Use approved hosted or self-hosted models, managed in one place.</p>
            </article>
            <article className="home-feature">
              <div className="home-feature-art">
                <KnowledgeIllustration kind="review" />
              </div>
              <h3>Current knowledge</h3>
              <p>
                Track missing knowledge, schedule reviews and keep answers accurate as documents
                change.
              </p>
            </article>
          </div>
          <div className="home-extras">
            {extras.map((item) => (
              <article key={item.title}>
                <HomeIcon kind={item.icon} size={48} />
                <h3>{item.title}</h3>
                <p>{item.text}</p>
              </article>
            ))}
          </div>
        </section>
        <section
          className="home-integrations"
          id="home-integrations"
          aria-labelledby="home-integrations-title"
        >
          <p className="home-eyebrow">Integrations</p>
          <h2 id="home-integrations-title">Works with your existing tools</h2>
          <div className="home-integrations-grid">
            {integrations.map((group) => (
              <article key={group.title}>
                <h3>{group.title}</h3>
                <p>{group.text}</p>
                <ul className="home-logo-grid">
                  {group.items.map((item) => (
                    <li key={item}>
                      <IntegrationLogoMark name={item.replace(/ \(MCP\)$/, '')} />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>
        <section className="home-final" aria-labelledby="home-final-title">
          <div className="home-section-mood">
            <HomeIcon kind="spark" />
          </div>
          <p className="home-eyebrow">Deployment</p>
          <h2 id="home-final-title">Put your company knowledge to work.</h2>
          <Link className="button button-primary" to={destination}>
            {user ? 'Open workspace' : 'Sign in to get started'}{' '}
            <ArrowRight20Regular aria-hidden="true" />
          </Link>
        </section>
      </main>
      <footer className="home-footer">
        <a href="/third-party-notices.txt">Asset licenses</a>
        <span>KnowledgeBridge</span>
        <span>Cited answers from your company knowledge.</span>
        <a href="#home-content">Back to top</a>
      </footer>
    </div>
  );
}
