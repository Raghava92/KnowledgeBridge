import './guide.css';
import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../auth/SessionProvider';
import { useServices } from '../../services/ServicesProvider';
import { SearchField } from '../../components/ui/SearchField';
import { matchesSearch } from '../../domain/search';
import { Select } from '../../components/ui/Select';
import { ExportMenu } from '../../components/ui/ExportMenu';
import { guideTopics, guideText } from './guideContent';
export function KnowledgeGuide() {
  const { user } = useSession();
  const { mode } = useServices();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState('start');
  const heading = useRef<HTMLHeadingElement>(null);
  const focusTopic = useRef(false);
  const topics = guideTopics.filter((topic) => !topic.admin || user?.role === 'ADMIN');
  const words = search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matching = topics.filter((topic) =>
    matchesSearch([topic.title, topic.summary, ...topic.steps, topic.note ?? ''].join(' '), search),
  );
  const current = matching.find((topic) => topic.id === selected) ?? matching[0];
  function chooseTopic(id: string) {
    const same = current?.id === id;
    focusTopic.current = !same;
    setSelected(id);
    if (same) heading.current?.focus();
  }
  useEffect(() => {
    if (focusTopic.current) {
      heading.current?.focus();
      focusTopic.current = false;
    }
  }, [current?.id]);
  return (
    <section className="knowledge-guide" aria-labelledby="guide-heading">
      <header className="guide-heading">
        <div>
          <h2 id="guide-heading">Guide</h2>
          <p>Find a topic, follow the steps, and get back to your work.</p>
        </div>
        <ExportMenu
          openBelow
          title="Guide"
          filename="guide"
          text={() => guideText(topics)}
          sections={topics.map((topic) => ({
            heading: topic.title,
            body:
              topic.summary +
              '\n\n' +
              topic.steps.map((step, index) => index + 1 + '. ' + step).join('\n') +
              (topic.note ? '\n\n' + topic.note : ''),
          }))}
          json={() => ({ version: 1, audience: user?.role ?? 'USER', topics })}
        />
      </header>
      <p className="guide-service-note">
        {mode === 'demo'
          ? 'You are using the local preview. Some connections and live metrics need the backend; example Analytics data is clearly marked.'
          : 'Available actions depend on your role, source permissions and connected service capabilities.'}
      </p>
      <div className="guide-tools">
        <SearchField label="Search the guide" value={search} onChange={setSearch} />
        <Select
          compact
          label="Guide topic"
          value={current?.id ?? ''}
          options={
            matching.length
              ? matching.map((topic) => ({ value: topic.id, label: topic.title }))
              : [{ value: '', label: 'No matching topics' }]
          }
          onChange={chooseTopic}
        />
      </div>
      <p className="guide-topic-count" role="status">
        {matching.length} {matching.length === 1 ? 'topic' : 'topics'}
        {words.length ? ' match your search' : ' available'} · Export includes your complete guide
      </p>
      {current ? (
        <article id="guide-topic" className="guide-topic" key={current.id}>
          <h3 ref={heading} tabIndex={-1}>
            {current.title}
          </h3>
          <p className="guide-summary">{current.summary}</p>
          <ol>
            {current.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          {current.note && <p className="guide-note">{current.note}</p>}
          {current.links && (
            <nav className="guide-related" aria-label="Related pages">
              {current.links.map((link) => (
                <Link key={link.to} className="text-link" to={link.to}>
                  {link.label}
                </Link>
              ))}
            </nav>
          )}
        </article>
      ) : (
        <p>No topics match. Try “tokens”, “model”, “history” or “sources”.</p>
      )}
      <nav className="guide-topic-index" aria-label="Guide topics">
        {matching.map((topic) => (
          <button
            key={topic.id}
            type="button"
            aria-pressed={current?.id === topic.id}
            aria-controls="guide-topic"
            onClick={() => chooseTopic(topic.id)}
          >
            {topic.title}
          </button>
        ))}
      </nav>
    </section>
  );
}
