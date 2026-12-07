import { createContext } from 'react';
import type { phosphorIcons } from './phosphorIcons';

export const IconSetContext = createContext<typeof phosphorIcons | null>(null);
