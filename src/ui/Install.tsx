import { signal } from '@preact/signals';

interface InstallEvent extends Event {
  prompt(): Promise<void>;
}
const ready = signal<InstallEvent | null>(null);
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  ready.value = e as InstallEvent;
});
addEventListener('appinstalled', () => (ready.value = null));

const installed = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Sur iPhone, l'appli installée ne partage pas la session de Safari : il faut l'installer avant de se connecter. */
export function InstallHint({ signedIn }: { signedIn?: boolean }) {
  if (installed()) return null;
  if (ios) {
    return (
      <aside class="install">
        <strong>{signedIn ? 'Installe IMG-HUB sur ton iPhone.' : 'Sur iPhone, installe l’appli avant de te connecter.'}</strong>
        <p>Dans Safari, touche le bouton Partager, puis « Sur l’écran d’accueil ». Ouvre ensuite IMG-HUB depuis son icône{signedIn ? ' et reconnecte-toi une fois' : ''}.</p>
      </aside>
    );
  }
  if (!ready.value) return null;
  return (
    <aside class="install">
      <strong>Installe IMG-HUB sur cet appareil.</strong>
      <p>Elle s’ouvre comme une appli et les photos s’envoient même après une coupure de réseau.</p>
      <button type="button" class="btn quiet" onClick={() => void ready.value?.prompt()}>Installer</button>
    </aside>
  );
}
