import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { reloadOnStaleBuild } from './app/staleBuildReload';
import './styles/global.css';
import './styles/keyframes.css';
import './styles/folders.css';
import './styles/plugins.css';
import './styles/fluid.css';
import './styles/compact.css';
import './styles/menus.css';
import './styles/cards.css';
import './styles/themes.css';
import './styles/blur-themes.css';
import './styles/motion-overlays.css';
import './styles/surfaces.css';

const root = document.getElementById('root');
if (!root) throw new Error('KnowledgeBridge root element is missing.');
reloadOnStaleBuild(window);

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
