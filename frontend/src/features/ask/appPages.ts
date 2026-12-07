import type { KnowledgeListItem } from '../../domain/knowledge';
import type { Folder } from '../../services/folderService';
import type { PickItem } from './ReminderAssist';

type Page = { id: string; title: string; detail: string; link: string; admin?: true };

/** Every page and feature a reminder can point at with @page, besides chats and notes. */
const PAGES: Page[] = [
  { id: 'ask', title: 'New chat', detail: 'Ask', link: '/' },
  { id: 'history', title: 'History', detail: 'Chats', link: '/collections' },
  { id: 'library', title: 'Collections', detail: 'Chats, notes and prompts', link: '/collections' },
  { id: 'notebook', title: 'Notebook', detail: 'Notes', link: '/collections?tab=notebook' },
  {
    id: 'notifications',
    title: 'Notifications',
    detail: 'Reminders and notices',
    link: '/notifications',
  },
  {
    id: 'reminders',
    title: 'Reminders',
    detail: 'Notifications',
    link: '/notifications?tab=reminders',
  },
  {
    id: 'requests',
    title: 'Knowledge requests',
    detail: 'Collections',
    link: '/collections?tab=requests',
  },
  {
    id: 'reviews',
    title: 'Source reviews',
    detail: 'Collections',
    link: '/collections?tab=reviews',
  },
  { id: 'plugins', title: 'Plugins', detail: 'Connectors and chat apps', link: '/plugins' },
  { id: 'analytics', title: 'Analytics', detail: 'Usage and costs', link: '/usage' },
  { id: 'settings', title: 'Settings', detail: 'Appearance', link: '/settings' },
  {
    id: 'preferences',
    title: 'Preferences',
    detail: 'Settings',
    link: '/settings?section=preferences',
  },
  { id: 'security', title: 'Security', detail: 'Settings', link: '/settings?section=security' },
  { id: 'guide', title: 'Guide', detail: 'Help', link: '/settings?section=guide' },
  { id: 'help', title: 'Help', detail: 'Help', link: '/help' },
  { id: 'account', title: 'Account', detail: 'Your account', link: '/account' },
  { id: 'knowledge', title: 'Company knowledge', detail: 'Admin', link: '/knowledge', admin: true },
  {
    id: 'add-knowledge',
    title: 'Add knowledge',
    detail: 'Admin',
    link: '/knowledge/new',
    admin: true,
  },
  { id: 'trash', title: 'Trash', detail: 'Admin', link: '/knowledge/trash', admin: true },
  {
    id: 'duplicates',
    title: 'Duplicates',
    detail: 'Admin',
    link: '/knowledge?tab=duplicates',
    admin: true,
  },
  { id: 'models', title: 'AI models', detail: 'Admin', link: '/models', admin: true },
  {
    id: 'access',
    title: 'Access',
    detail: 'Admin: people and groups',
    link: '/access',
    admin: true,
  },
  {
    id: 'privacy',
    title: 'Privacy and data',
    detail: 'Admin',
    link: '/knowledge?tab=privacy',
    admin: true,
  },
];

/**
 * What @page offers: the app's pages (admin pages only to admins), then knowledge folders and knowledge items the person
 * can see. Each carries the in-app path the reminder opens.
 */
export function pageChoices(
  admin: boolean,
  folders: Folder[],
  items: KnowledgeListItem[],
): PickItem[] {
  return [
    ...PAGES.filter((page) => admin || !page.admin).map((page): PickItem => ({
      id: 'page:' + page.id,
      kind: 'page',
      title: page.title,
      detail: page.detail,
      link: page.link,
    })),
    ...folders.map((folder): PickItem => ({
      id: 'folder:' + folder.id,
      kind: 'page',
      title: folder.name,
      detail: 'Folder · ' + folder.path,
      link: '/knowledge/folders/' + folder.id,
    })),
    ...items.slice(0, 500).map((item): PickItem => ({
      id: 'item:' + item.id,
      kind: 'page',
      title: item.title,
      detail: 'Knowledge',
      link: '/sources/' + encodeURIComponent(item.id),
    })),
  ];
}
