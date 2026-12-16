import { addFiles, target } from '../drafts';

/**
 * Ouvre l'appareil photo du téléphone ou la galerie. On passe par le système
 * plutôt que par la caméra du navigateur : les web apps installées sur iPhone
 * redemandent l'autorisation ou figent l'image.
 */
export function pick(source: 'camera' | 'video' | 'gallery', roomId?: string) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = source === 'camera' ? 'image/*' : source === 'video' ? 'video/*' : 'image/*,video/*';
  if (source !== 'gallery') input.setAttribute('capture', 'environment');
  else input.multiple = true;
  // Rattaché à la page : sinon Safari peut l'oublier pendant la prise de vue
  input.hidden = true;
  document.body.append(input);
  input.addEventListener('change', () => {
    if (roomId) target.value = roomId;
    void addFiles([...(input.files ?? [])], source === 'gallery');
    input.remove();
  });
  input.addEventListener('cancel', () => input.remove());
  input.click();
}
