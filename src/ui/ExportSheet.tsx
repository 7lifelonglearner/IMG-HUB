import { useEffect, useRef, useState } from 'preact/hooks';
import type { Photo } from '../backend/types';
import { apercu } from '../config';
import { canShare, download, makeFiles, makePdf, shareFiles, type Ready } from '../lib/export';
import { messageOf } from '../lib/errors';
import { plural, size } from '../lib/text';
import { toast } from '../store';
import { Sheet } from './Sheet';

/**
 * Export en deux temps : préparer, puis enregistrer. Le menu de partage doit
 * répondre à un appui direct, donc il ne peut pas s'ouvrir seul après l'attente.
 */
export function ExportSheet({ photos: all, roomId, onClose }: { photos: Photo[]; roomId?: string; onClose(): void }) {
  const [perPage, setPerPage] = useState<1 | 2>(2);
  const [done, setDone] = useState<number | null>(null);
  const [ready, setReady] = useState<Ready | null>(null);
  const stopped = useRef(false);
  useEffect(() => () => { stopped.current = true; }, []);
  const pdf = !!roomId;
  // Un PDF ne contient que des images : les vidéos restent dans le salon
  const photos = pdf ? all.filter((p) => p.media !== 'video') : all;
  const videos = all.length - photos.length;
  const hasVideo = photos.some((p) => p.media === 'video');

  const start = async () => {
    setDone(0);
    try {
      const stop = () => stopped.current;
      setReady(roomId ? await makePdf(roomId, photos, perPage, setDone, stop) : await makeFiles(photos, setDone, stop));
    } catch (e) {
      toast(messageOf(e));
      onClose();
    }
  };
  useEffect(() => { if (!pdf) void start(); }, []);

  const total = ready?.files.reduce((n, f) => n + f.size, 0) ?? 0;
  return (
    <Sheet title={pdf ? 'Exporter en PDF' : 'Enregistrer ou partager'} onClose={onClose}>
      {ready ? (
        <>
          <p>{ready.files.length ? `${pdf ? 'PDF prêt' : hasVideo ? plural(ready.files.length, 'fichier prêt', 'fichiers prêts') : plural(ready.files.length, 'photo prête', 'photos prêtes')} (${size(total)}).` : 'Rien de disponible.'}</p>
          {ready.missing > 0 && <p class="warn">{plural(ready.missing, 'fichier manque', 'fichiers manquent')} : pas de réseau, ou supprimé entre-temps.</p>}
          {apercu && <p class="note">L’enregistrement est bloqué dans cet aperçu. Il marche dans l’appli publiée.</p>}
          {!apercu && ready.files.length > 0 && (
            <div class="stack">
              {canShare(ready.files) && (
                <button type="button" class="btn wide" onClick={() => void shareFiles(ready.files).then((ok) => ok && onClose(), () => download(ready.files))}>
                  Envoyer ou enregistrer
                </button>
              )}
              <button type="button" class={canShare(ready.files) ? 'btn quiet wide' : 'btn wide'} onClick={() => { download(ready.files); onClose(); }}>
                Télécharger
              </button>
            </div>
          )}
        </>
      ) : done !== null ? (
        <>
          <p>Préparation : {done} sur {photos.length}</p>
          <progress max={photos.length} value={done} aria-label="Préparation" />
        </>
      ) : (
        <>
          <p>{plural(photos.length, 'photo')}, dans l’ordre du tableau.</p>
          {videos > 0 && <p class="note">{videos > 1 ? `Les ${videos} vidéos ne vont pas dans le PDF.` : 'La vidéo ne va pas dans le PDF.'} On peut les enregistrer une par une depuis la visionneuse.</p>}
          <fieldset class="chips">
            <legend>Mise en page</legend>
            <button type="button" aria-pressed={perPage === 2} onClick={() => setPerPage(2)}>2 photos par page</button>
            <button type="button" aria-pressed={perPage === 1} onClick={() => setPerPage(1)}>1 photo par page</button>
          </fieldset>
          <button type="button" class="btn wide" disabled={!photos.length} onClick={() => void start()}>Préparer le PDF</button>
        </>
      )}
    </Sheet>
  );
}
