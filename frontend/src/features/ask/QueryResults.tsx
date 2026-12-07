import { ThinkingTrace } from './ThinkingTrace';
import { knowledgeTypeLabels } from '../../domain/knowledge';
import {
  QuestionCircle20Regular as CircleHelp,
  ArrowUpRight16Regular as ArrowUpRight,
} from '../../components/ui/appIcons';
import { Link, useLocation } from 'react-router-dom';
import type { ChatResult, QueryResult, Source } from '../../domain/knowledge';
import { memo, useMemo, useState } from 'react';
import { Presence } from '../../motion/Presence';

import { tonePresentation } from './tonePresentation';
import { AnswerMarkdown, Inline } from './AnswerMarkdown';
import { CitationPane } from './CitationPane';
import type { CitationQuote } from './CitationPane';

const revealed = new Set<string>();
/** True the first time this answer is shown in the session, so a new answer fades in and a reopened chat does not replay it. */
function firstShow(id: string | undefined) {
  if (!id || revealed.has(id)) return false;
  revealed.add(id);
  return true;
}

/** An excerpt from keyword search with its matched words, sent between ⟦ and ⟧, shown as highlights. */
function Marked({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/(⟦[^⟧]*⟧)/)
        .map((part, index) =>
          part.startsWith('⟦') ? <mark key={index}>{part.slice(1, -1)}</mark> : part,
        )}
    </>
  );
}

/** "All words" or "Matches 2 of 3: budget, travel": how much of the query a keyword result holds. */
function matchLabel(source: Source) {
  if (!source.matched || !source.terms) return null;
  return source.matched.length === source.terms
    ? 'All words'
    : `Matches ${source.matched.length} of ${source.terms}: ${source.matched.join(', ')}`;
}

function SourceList({ sources, title }: { sources: Source[]; title: string }) {
  const location = useLocation();
  const keyword = sources.some((source) => source.excerpts !== undefined);
  const partial =
    keyword &&
    sources.length > 0 &&
    sources.every(
      (source) => source.matched && source.terms && source.matched.length < source.terms,
    );
  return (
    <div className="search-answer-card">
      <section className="results-section" aria-label={title}>
        <header className="result-header">
          <h2>{keyword ? 'Matching items' : title}</h2>
          <span className="result-count">
            {sources.length} {sources.length === 1 ? 'item' : 'items'}
          </span>
        </header>
        {partial && (
          <p className="search-partial" role="note">
            No item holds every word. These hold some of them.
          </p>
        )}
        {sources.length === 0 && (
          <p className="muted">
            {keyword
              ? 'No item holds these words. Check the spelling, use fewer words, or drop a quoted phrase.'
              : 'No matching sources. Try a different name, topic, or identifier.'}
          </p>
        )}
        {sources.map((source) => (
          <article key={source.id} className="source-card">
            <span className="source-rank" aria-label={`Rank ${source.rank}`}>
              {source.rank}
            </span>
            <div>
              <Link
                className="source-title"
                to={`/sources/${encodeURIComponent(source.id)}`}
                state={{ returnTo: location.pathname + location.search, cited: [source.snippet] }}
              >
                {source.title} <ArrowUpRight aria-hidden="true" />
              </Link>
              <p className="source-meta">
                {[
                  source.path,
                  knowledgeTypeLabels[source.type],
                  source.owner,
                  new Date(source.createdAt).toLocaleDateString(),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {source.excerpts?.length ? (
                source.excerpts.map((excerpt, index) => (
                  <p key={index} className="source-snippet">
                    <Marked text={excerpt} />
                  </p>
                ))
              ) : (
                <p className="source-snippet">{source.snippet}</p>
              )}
              {keyword && (
                <p className="source-match">
                  {matchLabel(source)}
                  {source.sections
                    ? ` · ${source.sections} matching ${source.sections === 1 ? 'section' : 'sections'}`
                    : ''}
                </p>
              )}
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}

function QueryBody({
  result,
  demo,
  question,
  thinking = true,
}: {
  result: QueryResult;
  demo: boolean;
  question?: string;
  thinking?: boolean;
}) {
  const [passage, setPassage] = useState<string | null>(null);
  const [reveal] = useState(() => firstShow(result.request?.requestId));
  const sourceById = useMemo(
    () => new Map(result.sources.map((source) => [source.id, source])),
    [result.sources],
  );
  const groups = useMemo(() => {
    const grouped = new Map<string, CitationQuote[]>();
    if (result.kind === 'answer')
      for (const citation of result.citations) {
        const { sourceId, snippet, locator } = citation;
        const quotes = grouped.get(sourceId);
        const entry = locator ? { snippet, locator } : { snippet };
        if (!quotes) grouped.set(sourceId, [entry]);
        else if (!quotes.some((quote) => quote.snippet === snippet && quote.locator === locator))
          quotes.push(entry);
      }
    return [...grouped].map(([sourceId, citations]) => ({ sourceId, citations }));
  }, [result]);
  if (result.kind === 'search')
    return <SourceList sources={result.sources} title="Ranked sources" />;
  if (result.kind === 'reply')
    return (
      <div className="answer-card reply-card" data-reveal={reveal || undefined}>
        <div className="answer-reading">
          <section className="answer-section" aria-label="Reply">
            <AnswerMarkdown text={result.answer} reveal={reveal} />
          </section>
        </div>
      </div>
    );
  if (result.kind === 'gap')
    return (
      <div className="page-stack">
        {thinking && result.thinking?.length ? <ThinkingTrace steps={result.thinking} /> : null}
        {result.coverageTruncated && (
          <p role="status">
            Partial document coverage: this request did not examine all extracted content.
          </p>
        )}
        {result.request?.understoodAs && (
          <p className="understood-as">
            Understood as: <q>{result.request.understoodAs}</q>
          </p>
        )}
        <section className="gap-card" aria-label="Knowledge gap">
          <CircleHelp aria-hidden="true" />
          <div>
            <h3>More evidence is needed</h3>
            <p>{result.message}</p>
          </div>
        </section>
        {question && (
          <div className="gap-actions">
            <Link
              className="button button-secondary"
              to="/workspace?tab=requests"
              state={{ question }}
            >
              Request missing knowledge
            </Link>
          </div>
        )}
      </div>
    );
  const presentation =
    result.tone && result.tone !== 'short' ? tonePresentation(result.tone) : null;
  const quotes = result.kind === 'answer' ? result.answer.split('\n\n') : [];
  function evidenceLinks(sourceIds: string[], summary = false) {
    if (result.kind !== 'answer') return null;
    return (
      <div
        className="section-evidence"
        aria-label={summary ? 'Summary evidence' : 'Section evidence'}
      >
        {sourceIds.map((id) => {
          const index = groups.findIndex((group) => group.sourceId === id);
          if (index < 0) return null;
          return (
            <button
              key={id}
              type="button"
              aria-label={(summary ? 'Summary source ' : 'Source ') + (index + 1)}
              aria-haspopup="dialog"
              onClick={() => setPassage(id)}
            >
              Source {index + 1}
              <ArrowUpRight aria-hidden="true" />
            </button>
          );
        })}
      </div>
    );
  }
  const activeGroup = groups.find((group) => group.sourceId === passage);
  return (
    <div className="answer-card" data-reveal={reveal || undefined}>
      {thinking && result.kind === 'answer' && result.thinking?.length ? (
        <ThinkingTrace steps={result.thinking} />
      ) : null}
      {result.coverageTruncated && (
        <p role="status">
          Partial document coverage: this request did not examine all extracted content.
        </p>
      )}
      {result.request?.understoodAs && (
        <p className="understood-as">
          Understood as: <q>{result.request.understoodAs}</q>
        </p>
      )}
      <div className="answer-reading">
        {presentation && (
          <section className="answer-summary" aria-label="Answer style">
            <h2>{presentation.heading}</h2>
            <p className="muted">{presentation.intro}</p>
          </section>
        )}
        {result.sections?.length ? (
          <div className="answer-sections">
            {result.sections.map((section, index) => (
              <section key={index} className="answer-section">
                <h3>{section.title}</h3>
                <AnswerMarkdown text={section.content} reveal={reveal} />
                {evidenceLinks(section.sourceIds)}
              </section>
            ))}
          </div>
        ) : (
          <section className="answer-section">
            <h2>Answer</h2>
            {presentation?.style === 'bullets' ? (
              <ul>
                {quotes.map((text, index) => (
                  <li key={index} className="answer-text">
                    <Inline text={text} />
                  </li>
                ))}
              </ul>
            ) : (
              <AnswerMarkdown text={result.answer} reveal={reveal} />
            )}
          </section>
        )}
      </div>
      <header className="answer-label answer-tags">
        {demo && <span>Source excerpts</span>}
        <span className="answer-source-count">
          {groups.length > 0
            ? `${groups.length} ${groups.length === 1 ? 'source' : 'sources'} cited`
            : `${result.sources.length} ${result.sources.length === 1 ? 'source' : 'sources'}`}
        </span>
      </header>
      <section className="citations" aria-label="Answer citations">
        <header className="citations-heading">
          <h2>Citations</h2>
        </header>
        {groups.map(({ sourceId }, index) => {
          const source = sourceById.get(sourceId);
          return (
            <button
              key={sourceId}
              type="button"
              className="citation-link"
              aria-haspopup="dialog"
              onClick={() => setPassage(sourceId)}
            >
              <span className="citation-title">
                {index + 1}. {source?.title ?? sourceId}
              </span>
              {source?.owner && <span className="citation-owner">{source.owner}</span>}
              <ArrowUpRight aria-hidden="true" />
            </button>
          );
        })}
      </section>
      <p className="verification-note">
        Verify the original sources before making important business decisions. Generated answers
        are not official company authority.
      </p>
      <Presence mode="wait">
        {activeGroup && (
          <CitationPane
            key={activeGroup.sourceId}
            sourceId={activeGroup.sourceId}
            title={sourceById.get(activeGroup.sourceId)?.title ?? activeGroup.sourceId}
            quotes={activeGroup.citations}
            onClose={() => setPassage(null)}
          />
        )}
      </Presence>
    </div>
  );
}

const SingleResultView = memo(function SingleResultView({
  result,
  demo,
  question,
  thinking = true,
}: {
  result: QueryResult;
  demo: boolean;
  question?: string;
  thinking?: boolean;
}) {
  const location = useLocation();
  return (
    <div className="page-stack">
      <QueryBody
        result={result}
        demo={demo}
        thinking={thinking}
        {...(question ? { question } : {})}
      />
      {Boolean(result.matchedEntities?.length) && (
        <section className="entity-match-section" aria-label="Matched entities">
          <h2>Matched entities & associated knowledge</h2>
          <div className="entity-match-grid">
            {result.matchedEntities?.map((match, index) => (
              <article className="entity-profile-card" key={index}>
                <header>
                  <span className="entity-avatar" aria-hidden="true">
                    {match.entity.name.slice(0, 1).toUpperCase()}
                  </span>
                  <div>
                    <small>
                      {match.entity.kind === 'person'
                        ? 'Person'
                        : match.entity.kind === 'project'
                          ? 'Project'
                          : 'Team'}
                    </small>
                    <h3>{match.entity.name}</h3>
                  </div>
                </header>
                <dl>
                  {match.entity.email && (
                    <>
                      <dt>Email</dt>
                      <dd>{match.entity.email}</dd>
                    </>
                  )}
                  {match.entity.phone && (
                    <>
                      <dt>Phone</dt>
                      <dd>{match.entity.phone}</dd>
                    </>
                  )}
                  {(['teams', 'projects', 'aliases'] as const).map((field) =>
                    match.entity[field]?.length ? (
                      <div className="entity-profile-list" key={field}>
                        <dt>
                          {field === 'teams'
                            ? 'Teams'
                            : field === 'projects'
                              ? 'Projects'
                              : 'Also known as'}
                        </dt>
                        <dd>
                          {match.entity[field]?.map((value) => (
                            <span className="entity-profile-chip" key={value}>
                              {value}
                            </span>
                          ))}
                        </dd>
                      </div>
                    ) : null,
                  )}
                </dl>
                <h4>Associated knowledge</h4>
                <ul className="entity-associated-sources">
                  {match.sourceIds.map((id) => {
                    const source = result.sources.find((item) => item.id === id);
                    return source ? (
                      <li key={id}>
                        <Link
                          to={'/sources/' + encodeURIComponent(id)}
                          state={{ returnTo: location.pathname + location.search }}
                        >
                          {source.title}
                          <ArrowUpRight aria-hidden="true" />
                        </Link>
                      </li>
                    ) : null;
                  })}
                </ul>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
});

/** One response, or several numbered questions answered together: each under its own heading, with its own citations. */
export const QueryResults = memo(function QueryResults({
  result,
  demo,
  question,
}: {
  result: ChatResult;
  demo: boolean;
  question?: string;
}) {
  if (result.kind !== 'multi')
    return <SingleResultView result={result} demo={demo} {...(question ? { question } : {})} />;
  // Deep thinking works the same way for every question: its steps are shown once, above all the answers.
  const steps = result.parts.flatMap((part, index) =>
    part.result.kind === 'answer' || part.result.kind === 'gap'
      ? (part.result.thinking ?? []).map((step) => 'Q' + (index + 1) + ' · ' + step)
      : [],
  );
  return (
    <div className="multi-answer">
      {steps.length > 0 && <ThinkingTrace steps={steps} />}
      {result.parts.map((part, index) => (
        <section
          key={index}
          className="multi-part"
          aria-label={'Question ' + (index + 1) + ': ' + part.question}
        >
          <h2 className="multi-title">
            <span className="multi-number">Q{index + 1}</span>
            {part.question}
          </h2>
          {part.result.cached && (
            <p className="multi-state">
              <span className="response-tone">
                {part.result.cached.state === 'saved'
                  ? part.result.kind === 'search'
                    ? 'Saved results'
                    : 'Saved answer'
                  : part.result.kind === 'search'
                    ? 'New results'
                    : 'New answer'}
              </span>
            </p>
          )}
          <SingleResultView
            result={part.result}
            demo={demo}
            question={part.question}
            thinking={false}
          />
        </section>
      ))}
    </div>
  );
});
