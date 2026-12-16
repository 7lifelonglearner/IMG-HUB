// Tableaux fictifs du mode essai, dessinés pour IMG-HUB (aucune vraie photo de classe).
import sols1 from './sols-1.jpg';
import sols2 from './sols-2.jpg';
import sols3 from './sols-3.jpg';
import poutre1 from './poutre-1.jpg';
import poutre2 from './poutre-2.jpg';
import topo1 from './topo-1.jpg';
import analyse1 from './analyse-1.jpg';

export interface Board { id: string; src: string; w: number; h: number }
export const boards: Board[] = [
  { id: 'sols-1', src: sols1, w: 1200, h: 900 },
  { id: 'sols-2', src: sols2, w: 1200, h: 900 },
  { id: 'sols-3', src: sols3, w: 1200, h: 900 },
  { id: 'poutre-1', src: poutre1, w: 1200, h: 900 },
  { id: 'poutre-2', src: poutre2, w: 1200, h: 900 },
  { id: 'topo-1', src: topo1, w: 1200, h: 900 },
  { id: 'analyse-1', src: analyse1, w: 1200, h: 900 },
];
