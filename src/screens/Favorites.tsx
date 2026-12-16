import { useEffect, useState } from 'preact/hooks';
import type { Photo } from '../backend/types';
import { attempt, backend, classId, data, roomById } from '../store';
import { kvGet, kvSet } from '../lib/db';
import { plural } from '../lib/text';
import { Empty, Top } from '../ui/bits';
import { Picture } from '../ui/Picture';
import { Viewer } from './Viewer';

export function Favorites({ open }: { open?: string }) {
  const ids = data.value?.favorites ?? [];
  const key = `favoris/${classId.value}`;
  const [all, setAll] = useState<Photo[] | null>(null);
  useEffect(() => {
    void (async () => {
      if (!all) setAll((await kvGet<Photo[]>(key)) ?? null);
      await attempt(async () => {
        const fresh = await backend.photosByIds(classId.value!, ids);
        setAll(fresh);
        await kvSet(key, fresh);
      });
    })();
  }, [ids.join()]);
  // Dans le plein écran, une photo qu'on vient de retirer reste visible jusqu'à la fermeture
  const list = (all ?? []).filter((p) => ids.includes(p.id) || p.id === open)
    .sort((a, b) => b.takenOn.localeCompare(a.takenOn) || a.position - b.position);

  return (
    <main class="page">
      <Top title="Mes favoris" fallback="#/" />
      {!list.length && (ids.length ? <p class="note" aria-busy="true">Chargement des photos</p>
        : <Empty title="Aucun favori"><p>Touche le cœur sur une photo pour la retrouver ici avant les examens. Toi seul vois tes favoris.</p></Empty>)}
      {list.length > 0 && <p class="note">{plural(list.length, 'photo')}</p>}
      <ul class="grid wide-grid">
        {list.map((p) => (
          <li key={p.id}>
            <a class="cell" href={`#/favoris/${p.id}`} aria-label={`Photo de ${roomById(p.roomId)?.name ?? 'salon supprimé'}`}><Picture id={p.id} alt="" /></a>
            <span class="cell-name">{roomById(p.roomId)?.name}</span>
          </li>
        ))}
      </ul>
      {open && list.some((p) => p.id === open) && <Viewer photos={list} id={open} base="#/favoris" />}
    </main>
  );
}
