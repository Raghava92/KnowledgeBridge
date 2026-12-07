import { createPluginService } from './pluginService';
import type { PluginTransport } from './pluginService';
import { createFileService } from './fileService';
import type { FileTransport } from './fileService';
import { createTrashService } from './trashService';
import type { TrashTransport } from './trashService';
import { createPrivacyService } from './privacyService';
import type { PrivacyTransport } from './privacyService';
import { createDuplicateService } from './duplicateService';
import { createConnectorService } from './connectorService';
import { createFolderService } from './folderService';
import type { FolderTransport } from './folderService';
import type { ConnectorTransport } from './connectorService';
import type { DuplicateTransport } from './duplicateService';
import { createProductivityService } from './productivityService';
import type { ProductivityTransport } from './productivityService';
import type { AppServices } from './ServicesProvider';
import { createSessionService } from './sessionService';
import type { SessionTransport } from './sessionService';
import { createKnowledgeService } from './knowledgeService';
import type { KnowledgeTransport } from './knowledgeService';
import { createEntityService } from './entityService';
import type { UsageAccessTransport } from './usageService';
import { createUsageService } from './usageService';
import { createModelService } from './modelService';
import { createModelAdminService } from './modelAdminService';
import type { ModelAdminTransport } from './modelAdminService';
import { createIntegrationService } from './integrationService';
import { createModelReportService } from './modelReportService';
import type { ModelReportTransport } from './modelReportService';
import { createSecurityService } from './securityService';
import { createAccessService } from './accessService';
import type { AccessTransport } from './accessService';
import type { SecurityTransport } from './securityService';
import { createLibraryService } from './libraryService';
import { createAlertsService } from './alertsService';
import type { AlertsTransport } from './alertsService';
import type { LibraryTransport } from './libraryService';
import { createChatService } from './chatService';
import { createBudgetService } from './budgetService';
import type { BudgetTransport } from './budgetService';
import { createWebhookService } from './webhookService';
import type { WebhookTransport } from './webhookService';
import { createMaintenanceService } from './maintenanceService';
import type { MaintenanceTransport } from './maintenanceService';
import { createLibrarySearchService } from './librarySearchService';
import type { LibrarySearchTransport } from './librarySearchService';
import type { ChatTransport } from './chatService';

export type BackendTransports = {
  access?: AccessTransport;
  library?: LibraryTransport;
  alerts?: AlertsTransport;
  chats?: ChatTransport;
  security?: SecurityTransport;
  files?: FileTransport;
  trash?: TrashTransport;
  duplicates?: DuplicateTransport;
  budgets?: BudgetTransport;
  webhooks?: WebhookTransport;
  maintenance?: MaintenanceTransport;
  librarySearch?: LibrarySearchTransport;
  connectors?: ConnectorTransport;
  folders?: FolderTransport;
  privacy?: PrivacyTransport;
  session: SessionTransport;
  knowledge: KnowledgeTransport;
  entities: Parameters<typeof createEntityService>[0];
  usage: Parameters<typeof createUsageService>[0];
  usageAccess?: UsageAccessTransport;
  models?: Parameters<typeof createModelService>[0];
  modelAdmin?: ModelAdminTransport;
  productivity?: ProductivityTransport;
  integrations?: Parameters<typeof createIntegrationService>[0];
  plugins?: PluginTransport;
  modelReports?: ModelReportTransport;
};

// Future transports compose through validated frontend service boundaries.
// Palette and interaction styling stay client-owned and independent of transports or provider brands.
export function createBackendServices(transports: BackendTransports): AppServices {
  return {
    mode: 'backend',
    ...(transports.access ? { access: createAccessService(transports.access) } : {}),
    ...(transports.library ? { library: createLibraryService(transports.library) } : {}),
    ...(transports.alerts ? { alerts: createAlertsService(transports.alerts) } : {}),
    ...(transports.chats ? { chats: createChatService(transports.chats) } : {}),
    ...(transports.security ? { security: createSecurityService(transports.security) } : {}),
    ...(transports.modelReports
      ? { modelReports: createModelReportService(transports.modelReports) }
      : {}),
    ...(transports.files ? { files: createFileService(transports.files) } : {}),
    ...(transports.trash ? { trash: createTrashService(transports.trash) } : {}),
    ...(transports.duplicates ? { duplicates: createDuplicateService(transports.duplicates) } : {}),
    ...(transports.budgets ? { budgets: createBudgetService(transports.budgets) } : {}),
    ...(transports.webhooks ? { webhooks: createWebhookService(transports.webhooks) } : {}),
    ...(transports.maintenance
      ? { maintenance: createMaintenanceService(transports.maintenance) }
      : {}),
    ...(transports.librarySearch
      ? { librarySearch: createLibrarySearchService(transports.librarySearch) }
      : {}),
    ...(transports.connectors ? { connectors: createConnectorService(transports.connectors) } : {}),
    ...(transports.folders ? { folders: createFolderService(transports.folders) } : {}),
    ...(transports.privacy ? { privacy: createPrivacyService(transports.privacy) } : {}),
    session: createSessionService(transports.session),
    knowledge: createKnowledgeService(transports.knowledge),
    entities: createEntityService(transports.entities),
    usage: createUsageService(transports.usage, transports.usageAccess),
    ...(transports.productivity
      ? { productivity: createProductivityService(transports.productivity) }
      : {}),
    ...(transports.models ? { models: createModelService(transports.models) } : {}),
    ...(transports.modelAdmin
      ? { modelAdmin: createModelAdminService(transports.modelAdmin) }
      : {}),
    ...(transports.integrations
      ? { integrations: createIntegrationService(transports.integrations) }
      : {}),
    ...(transports.plugins ? { plugins: createPluginService(transports.plugins) } : {}),
  };
}
