/**
 * The public home page's header links: the source code address (empty until the repository is published, shown as
 * "link coming soon") and the two guides the Documentation icon offers. The guide PDFs are in public/project.
 */
export const sourceCodeUrl = 'https://github.com/Raghava92/KnowledgeBridge';

/** A guide offered by the Documentation dialog: each opens on its own in the viewer at /home/view/<id>. */
export type ProjectGuide = {
  id: 'setup-guide' | 'user-manual';
  title: string;
  summary: string;
  note: string;
  url: string;
};

/** The two guides the Documentation dialog offers, in this order. */
export const documentationGuides: readonly ProjectGuide[] = [
  {
    id: 'setup-guide',
    title: 'Setup Guide',
    summary: 'Installation, configuration, deployment and maintenance.',
    note: 'PDF · 22 pages',
    url: '/project/KnowledgeBridge-Setup-Guide.pdf',
  },
  {
    id: 'user-manual',
    title: 'Complete User Manual',
    summary:
      'Every screen and task: asking questions, knowledge, models, plugins and administration.',
    note: 'PDF · 34 pages',
    url: '/project/KnowledgeBridge-User-Manual.pdf',
  },
];

/** Every document the in-app viewer can open, by its /home/view/<id> name: the two guides. */
export const viewableDocuments: readonly { id: string; title: string; url: string }[] = documentationGuides;
