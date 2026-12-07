import { useId } from 'react';
import type { ReactNode } from 'react';

type Illustration = 'flow' | 'evidence' | 'models' | 'gaps' | 'library' | 'review';
type Tone = 'card' | 'sunk' | 'soft' | 'accent' | 'selected';

const descriptions: Record<Illustration, string> = {
  flow: 'Illustration: a chat window where a question gets an answer with numbered citations linked to a source.',
  evidence:
    'Illustration: an answer whose cited sentence links to the highlighted passage in the original document.',
  models:
    'Illustration: hosted, self-hosted and local models connected to one selection, with the local model chosen.',
  gaps: 'Illustration: a knowledge-request board with missing, assigned and resolved columns.',
  library: 'Illustration: a source library list with one file open at the highlighted passage.',
  review:
    'Illustration: a review calendar, a checked document and two reviewers leaving a comment.',
};

/** A rounded panel; the tone picks its fill from the page theme (see home.css, "Knowledge illustrations"). */
function Panel({
  x,
  y,
  w,
  h,
  r = 12,
  tone = 'card',
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  r?: number;
  tone?: Tone;
}) {
  return <rect className={`ki-${tone}`} x={x} y={y} width={w} height={h} rx={r} />;
}

/** Placeholder text: one bar per width, `gap` apart. The first bar is darker when `title` is set. */
function Lines({
  x,
  y,
  widths,
  gap = 11,
  title = false,
}: {
  x: number;
  y: number;
  widths: number[];
  gap?: number;
  title?: boolean;
}) {
  return (
    <>
      {widths.map((width, index) => (
        <rect
          key={index}
          className={title && index === 0 ? 'ki-ink-strong' : 'ki-ink'}
          x={x}
          y={y + index * gap}
          width={width}
          height={5}
          rx={2.5}
        />
      ))}
    </>
  );
}

/** A filled accent circle with a check mark. */
function Check({ cx, cy, r = 10 }: { cx: number; cy: number; r?: number }) {
  return (
    <g>
      <circle className="ki-accent" cx={cx} cy={cy} r={r} />
      <path
        className="ki-mark"
        d={`M${cx - r * 0.42} ${cy + r * 0.02}l${r * 0.3} ${r * 0.3} ${r * 0.52} -${r * 0.62}`}
      />
    </g>
  );
}

/** A citation number on an accent circle. */
function Cite({ cx, cy, label }: { cx: number; cy: number; label: string }) {
  return (
    <g>
      <circle className="ki-accent" cx={cx} cy={cy} r={8.5} />
      <text className="ki-cite" x={cx} y={cy + 3.4}>
        {label}
      </text>
    </g>
  );
}

/** A person: a head and shoulders inside a circle. */
function Person({ cx, cy, r, tone }: { cx: number; cy: number; r: number; tone: Tone }) {
  return (
    <g>
      <circle className={`ki-${tone} ki-person`} cx={cx} cy={cy} r={r} />
      <circle className="ki-face" cx={cx} cy={cy - r * 0.22} r={r * 0.32} />
      <path
        className="ki-face"
        d={`M${cx - r * 0.56} ${cy + r * 0.64}a${r * 0.56} ${r * 0.5} 0 0 1 ${r * 1.12} 0Z`}
      />
    </g>
  );
}

/** A document page with a highlighted, accent-marked passage, used by the evidence and library scenes. */
function SourcePage() {
  return (
    <g className="ki-raise">
      <Panel x={226} y={14} w={152} h={172} r={14} />
      <Lines x={242} y={32} widths={[86]} title />
      <Lines x={242} y={50} widths={[120, 106, 114]} />
      <Panel x={236} y={88} w={132} h={40} r={8} tone="soft" />
      <rect className="ki-accent" x={236} y={88} width={4} height={40} rx={2} />
      <Lines x={250} y={98} widths={[104, 96, 70]} gap={10} />
      <Lines x={242} y={142} widths={[118, 92, 106]} />
    </g>
  );
}

const scenes: Record<Illustration, () => ReactNode> = {
  flow: () => (
    <>
      <g className="ki-raise">
        <Panel x={22} y={58} w={72} h={90} r={10} />
        <Lines x={32} y={72} widths={[46, 38, 50, 30]} gap={12} />
      </g>
      <g className="ki-raise">
        <Panel x={78} y={16} w={244} h={168} r={16} />
        <circle className="ki-ink" cx={95} cy={32} r={3} />
        <circle className="ki-ink" cx={105} cy={32} r={3} />
        <circle className="ki-ink" cx={115} cy={32} r={3} />
        <Panel x={176} y={46} w={130} h={26} r={13} tone="soft" />
        <Lines x={190} y={56.5} widths={[92]} />
        <Panel x={94} y={82} w={180} h={64} r={14} tone="sunk" />
        <Lines x={108} y={95} widths={[150, 128, 84]} gap={12} title />
        <Cite cx={208} cy={121.5} label="1" />
        <Cite cx={230} cy={121.5} label="2" />
        <Panel x={94} y={156} w={212} h={18} r={9} tone="sunk" />
        <Lines x={106} y={162.5} widths={[72]} />
        <circle className="ki-accent" cx={296} cy={165} r={5} />
      </g>
      <path className="ki-link" d="M239 121.5C262 121.5 282 127 306 127" />
      <g className="ki-raise">
        <Panel x={306} y={88} w={78} h={68} r={10} />
        <Lines x={316} y={100} widths={[44, 56]} />
        <Panel x={314} y={120} w={62} h={16} r={4} tone="soft" />
        <rect className="ki-accent" x={314} y={120} width={3} height={16} rx={1.5} />
        <Lines x={316} y={142} widths={[50]} />
      </g>
    </>
  ),
  evidence: () => (
    <>
      <g className="ki-raise">
        <Panel x={24} y={36} w={168} h={128} r={14} />
        <circle className="ki-soft" cx={41} cy={54} r={7} />
        <Lines x={54} y={51.5} widths={[72]} title />
        <Lines x={38} y={74} widths={[138, 120]} />
        <Panel x={32} y={96} w={152} h={18} r={5} tone="soft" />
        <Lines x={40} y={102.5} widths={[108]} />
        <Cite cx={170} cy={105} label="1" />
        <Lines x={38} y={126} widths={[128, 96]} gap={12} />
      </g>
      <SourcePage />
      <path className="ki-link ki-link-accent" d="M179 105C205 105 212 108 236 108" />
      <Check cx={370} cy={22} r={11} />
    </>
  ),
  models: () => (
    <>
      <path className="ki-link" d="M134 48C154 48 148 86 166 90" />
      <path className="ki-link" d="M134 152C154 152 148 114 166 110" />
      <path className="ki-link ki-link-accent" d="M234 100H266" />
      <g className="ki-raise">
        <Panel x={22} y={26} w={112} h={44} />
        <circle className="ki-sunk" cx={42} cy={48} r={10} />
        <circle className="ki-soft" cx={42} cy={48} r={4} />
        <text className="ki-label" x={58} y={52}>
          Hosted API
        </text>
      </g>
      <g className="ki-raise">
        <Panel x={22} y={130} w={112} h={44} />
        <circle className="ki-sunk" cx={42} cy={152} r={10} />
        <circle className="ki-soft" cx={42} cy={152} r={4} />
        <text className="ki-label" x={58} y={156}>
          Self-hosted
        </text>
      </g>
      <g className="ki-raise">
        <Panel x={166} y={66} w={68} h={68} r={20} />
        <path
          className="ki-accent"
          d="M200 84C202 96 204 98 216 100C204 102 202 104 200 116C198 104 196 102 184 100C196 98 198 96 200 84Z"
        />
      </g>
      <g className="ki-raise">
        <Panel x={266} y={78} w={112} h={44} tone="selected" />
        <circle className="ki-soft" cx={286} cy={100} r={10} />
        <circle className="ki-accent" cx={286} cy={100} r={4} />
        <text className="ki-label" x={302} y={104}>
          Local model
        </text>
      </g>
      <Check cx={374} cy={80} r={9} />
    </>
  ),
  gaps: () => (
    <>
      <g className="ki-raise">
        <Panel x={16} y={14} w={368} h={172} r={16} />
      </g>
      {[
        ['Missing', 'ki-open'],
        ['Assigned', 'ki-soft'],
        ['Resolved', 'ki-accent'],
      ].map(([label, dot], index) => {
        const x = 30 + index * 120;
        return (
          <g key={label}>
            <circle className={dot} cx={x + 5} cy={34} r={4} />
            <text className="ki-tag" x={x + 15} y={38}>
              {label}
            </text>
            <Panel x={x - 6} y={48} w={112} h={128} r={10} tone="sunk" />
          </g>
        );
      })}
      <Panel x={30} y={56} w={100} h={46} r={8} />
      <Lines x={40} y={68} widths={[70, 50]} />
      <Panel x={30} y={110} w={100} h={36} r={8} />
      <Lines x={40} y={122} widths={[58]} />
      <Panel x={150} y={56} w={100} h={60} r={8} />
      <Lines x={160} y={68} widths={[72, 54]} />
      <Panel x={160} y={94} w={34} h={12} r={6} tone="soft" />
      <Person cx={236} cy={100} r={9} tone="soft" />
      <Panel x={270} y={56} w={100} h={50} r={8} />
      <Lines x={280} y={68} widths={[70, 48]} />
      <Check cx={356} cy={92} r={8} />
      <Panel x={270} y={114} w={100} h={36} r={8} />
      <Lines x={280} y={126} widths={[60]} />
      <Check cx={356} cy={132} r={6} />
    </>
  ),
  library: () => (
    <>
      <g className="ki-raise">
        <Panel x={22} y={22} w={178} h={156} r={14} />
        <Lines x={36} y={38} widths={[64]} title />
        <Panel x={34} y={52} w={154} h={18} r={9} tone="sunk" />
        <circle className="ki-open" cx={46} cy={61} r={4} />
        <Panel x={30} y={106} w={162} h={30} r={8} tone="soft" />
        {[
          ['PDF', 80],
          ['DOCX', 111],
          ['MD', 142],
        ].map(([type, y], index) => (
          <g key={type}>
            <rect
              className={index === 1 ? 'ki-accent' : 'ki-sunk'}
              x={38}
              y={Number(y)}
              width={18}
              height={22}
              rx={4}
            />
            <Lines x={64} y={Number(y) + 5} widths={[78, 50]} gap={9} />
            <text className="ki-tag ki-tag-end" x={186} y={Number(y) + 14}>
              {type}
            </text>
          </g>
        ))}
      </g>
      <SourcePage />
      <path className="ki-link ki-link-accent" d="M192 121C212 121 214 108 236 108" />
    </>
  ),
  review: () => (
    <>
      <g className="ki-raise">
        <Panel x={24} y={50} w={92} h={86} r={12} />
        <Panel x={32} y={58} w={76} h={12} r={6} tone="soft" />
        {[0, 1, 2].map((row) =>
          [0, 1, 2, 3].map((column) =>
            row === 1 && column === 2 ? (
              <circle
                key={`${row}-${column}`}
                className="ki-accent"
                cx={40 + column * 20}
                cy={86 + row * 16}
                r={5.5}
              />
            ) : (
              <circle
                key={`${row}-${column}`}
                className="ki-ink"
                cx={40 + column * 20}
                cy={86 + row * 16}
                r={3.5}
              />
            ),
          ),
        )}
      </g>
      <path className="ki-link" d="M116 93H140" />
      <g className="ki-raise">
        <Panel x={140} y={18} w={132} h={164} r={14} />
        <Lines x={156} y={36} widths={[70]} title />
        <Lines x={156} y={54} widths={[100, 88, 96]} />
        <Panel x={150} y={92} w={112} h={30} r={8} tone="soft" />
        <Check cx={166} cy={107} r={8} />
        <Lines x={182} y={101} widths={[64, 44]} gap={9} />
        <Lines x={156} y={136} widths={[100, 76, 90]} />
      </g>
      <Check cx={270} cy={22} r={11} />
      <path className="ki-link" d="M272 114C284 114 286 114 296 114" />
      <Person cx={318} cy={66} r={16} tone="soft" />
      <Person cx={346} cy={66} r={16} tone="sunk" />
      <g className="ki-raise">
        <Panel x={296} y={94} w={86} h={44} r={12} />
        <Lines x={308} y={106} widths={[60, 40]} gap={10} />
      </g>
    </>
  ),
};

/**
 * Flat line-art scenes for the public home page. Every fill comes from the page theme (text, card and accent colours mixed
 * in home.css), so the same drawing suits light, dark and blurred themes without separate artwork.
 */
export function KnowledgeIllustration({ kind }: { kind: Illustration }) {
  const glow = `ki-glow-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  return (
    <svg
      className="knowledge-illustration"
      data-kind={kind}
      viewBox="0 0 400 200"
      width="400"
      height="200"
      role="img"
      aria-label={descriptions[kind]}
      focusable="false"
    >
      <defs>
        <radialGradient id={glow}>
          <stop offset="0" className="ki-glow-stop" stopOpacity=".22" />
          <stop offset="1" className="ki-glow-stop" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse fill={`url(#${glow})`} cx="200" cy="100" rx="190" ry="110" />
      {scenes[kind]()}
    </svg>
  );
}
