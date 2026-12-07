import { createDemoProductivity } from './productivity';
import type { SessionUser } from '../domain/session';
import type { AppServices } from '../services/ServicesProvider';
import { createDemoSessionService } from './session';
import { createDemoKnowledgeService } from './knowledge';
import { createDemoModels } from './models';
import { createDemoModelReports } from './modelReports';
import { createDemoLibrary } from '../services/libraryService';
import { createDemoAlerts } from '../services/alertsService';

export function createDemoServices(): AppServices {
  let user: SessionUser | null = null;
  const catalog = createDemoModels(() => user);
  const core = createDemoKnowledgeService(
    () => user,
    () => catalog.models.list(),
  );
  return {
    mode: 'demo',
    modelReports: createDemoModelReports(() => user),
    library: createDemoLibrary(() => user?.id ?? null),
    alerts: createDemoAlerts(() => user?.id ?? null),
    session: createDemoSessionService((identity) => {
      user = identity;
    }),
    ...core,
    ...catalog,
    productivity: createDemoProductivity(() => user, core.knowledge),
  };
}
