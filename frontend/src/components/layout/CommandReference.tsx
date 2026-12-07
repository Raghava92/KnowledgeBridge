import { Link } from 'react-router-dom';
import { slashCommands } from '../../domain/slashCommands';

export function CommandReference() {
  return (
    <section className="command-reference" aria-labelledby="commands-heading">
      <h2 id="commands-heading">Slash commands</h2>
      <p className="muted setting-help">Type / in the chat box to see commands.</p>
      <dl>
        {slashCommands.map((command) => (
          <div key={command.id}>
            <dt>
              <code>/{command.id}</code>
            </dt>
            <dd>{command.description}</dd>
          </div>
        ))}
      </dl>
      <p className="muted setting-help">
        Each appearance panel has a reset button that restores only that panel.
      </p>
      <p>
        <Link to="/settings?section=guide">Read the guide</Link>
      </p>
    </section>
  );
}
