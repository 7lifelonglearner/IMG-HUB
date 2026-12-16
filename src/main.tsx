import { render } from 'preact';
import '@fontsource/andika/latin-400.css';
import '@fontsource/andika/latin-700.css';
import '@fontsource/andika/latin-ext-400.css';
import '@fontsource/andika/latin-ext-700.css';
import './styles.css';
import { App } from './app';
import { boot } from './store';
import { loadDrafts } from './drafts';
import { registerWorker } from './ui/update';

render(<App />, document.getElementById('app')!);
void boot().then(loadDrafts).catch(console.error);
void registerWorker();
// Notification touchée alors que l'appli est déjà ouverte
navigator.serviceWorker?.addEventListener('message', (e) => { if (typeof e.data?.ouvrir === 'string' && e.data.ouvrir.startsWith('#/')) location.hash = e.data.ouvrir; });
// Demande au téléphone de ne pas effacer les photos en attente quand il manque de place
void navigator.storage?.persist?.();
