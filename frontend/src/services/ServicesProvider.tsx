import type { PluginService } from './pluginService';
import type { AccessService } from './accessService';
import type { FileService } from './fileService';
import type { TrashService } from './trashService';
import type { DuplicateService } from './duplicateService';
import type { ConnectorService } from './connectorService';
import type { PrivacyService } from './privacyService';
import type { ProductivityService } from './productivityService';
import type { IntegrationService } from './integrationService';
import type { ModelService } from './modelService';
import type { ModelAdminService } from './modelAdminService';
import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import type { SessionService } from './sessionService';
import type { KnowledgeService } from './knowledgeService';
import type { EntityService } from './entityService';
import type { UsageService } from './usageService';
import type { ModelReportService } from './modelReportService';
import type { SecurityService } from './securityService';
import type { LibraryService } from './libraryService';
import type { AlertsService } from './alertsService';
import type { FolderService } from './folderService';
import type { ChatService } from './chatService';
import type { BudgetService } from './budgetService';
import type { WebhookService } from './webhookService';
import type { MaintenanceService } from './maintenanceService';
import type { LibrarySearchService } from './librarySearchService';

export type AppServices = {
  mode: 'demo' | 'backend';
  security?: SecurityService;
  session: SessionService;
  knowledge: KnowledgeService;
  entities: EntityService;
  usage: UsageService;
  modelReports?: ModelReportService;
  files?: FileService;
  trash?: TrashService;
  duplicates?: DuplicateService;
  /** Monthly AI spending limits per group; administrators only. */
  budgets?: BudgetService;
  /** Signed posts to other systems when documents are indexed or a question goes unanswered; administrators only. */
  webhooks?: WebhookService;
  /** Scheduled upkeep and starter documents; administrators only. */
  maintenance?: MaintenanceService;
  /** Paged search inside document text on the server. */
  librarySearch?: LibrarySearchService;
  connectors?: ConnectorService;
  folders?: FolderService;
  privacy?: PrivacyService;
  models?: ModelService;
  modelAdmin?: ModelAdminService;
  integrations?: IntegrationService;
  plugins?: PluginService;
  access?: AccessService;
  library?: LibraryService;
  alerts?: AlertsService;
  /** Chat history on the server; without it chats last only for the browser session. */
  chats?: ChatService;
  productivity?: ProductivityService;
};

const ServicesContext = createContext<AppServices | null>(null);

export function ServicesProvider({
  services,
  children,
}: {
  services: AppServices;
  children: ReactNode;
}) {
  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

/** The services when a provider is present, else null (for parts that also run on their own, such as the chat store). */
export function useOptionalServices(): AppServices | null {
  return useContext(ServicesContext);
}

export function useServices() {
  const services = useContext(ServicesContext);
  if (!services) throw new Error('useServices must be used within ServicesProvider.');
  return services;
}
