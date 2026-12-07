import { useState } from 'react';
import type { ReactNode } from 'react';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import { Tabs } from '../../components/primitives';
import { Alert20Regular, Chat20Regular, Wrench20Regular } from '../../components/ui/appIcons';
import { ChatAppsSection, NotificationsSection } from './BridgePanel';
import { ToolsSection } from './McpToolsPanel';
import { PluginNotice } from './pluginLayout';

type Section = 'chat' | 'notifications' | 'tools';
const sections: ReadonlyArray<{ id: Section; label: string; icon: ReactNode }> = [
  { id: 'chat', label: 'Chat apps', icon: <Chat20Regular aria-hidden="true" /> },
  { id: 'notifications', label: 'Notifications', icon: <Alert20Regular aria-hidden="true" /> },
  { id: 'tools', label: 'Tools', icon: <Wrench20Regular aria-hidden="true" /> },
];

/**
 * Plugins › Channels: other places to use KnowledgeBridge from. Chat apps (ask from Slack or Teams), Notifications (get
 * alerts there too) and Tools (run a tool from a connected system), each in its own sub-tab.
 */
export function ChannelsPanel() {
  const { connectors } = useServices();
  const { user } = useSession();
  const [section, setSection] = useState<Section>('chat');
  if (!connectors) {
    return (
      <PluginNotice title="Not connected to a server">
        Chat apps, notifications and tools appear when this app runs with a KnowledgeBridge server.
      </PluginNotice>
    );
  }
  const admin = user?.role === 'ADMIN';
  return (
    <div className="plugin-tab">
      <Tabs label="Channel sections" tabs={sections} value={section} onChange={setSection} />
      {section === 'chat' && <ChatAppsSection service={connectors} admin={admin} />}
      {section === 'notifications' && <NotificationsSection service={connectors} admin={admin} />}
      {section === 'tools' && <ToolsSection service={connectors} admin={admin} />}
    </div>
  );
}
