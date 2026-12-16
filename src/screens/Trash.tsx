import { useEffect, useState } from 'preact/hooks';
import type { Photo } from '../backend/types';
import { attempt, backend, classId, isDelegate, me, personName, reload, roomById, syncError, toast } from '../store';
import { daysLeft } from '../lib/dates';
import { forget } from '../lib/photos';
import { messageOf } from '../lib/errors';
import { plural } from '../lib/text';
import { Act, Empty, Top } from '../ui/bits';
import { Picture } from '../ui/Picture';
import { ask } from '../ui/Sheet';

export function TrashPage() {
  const [list, setList] = useState<Photo[] | null>(null);
  const [error, setError] = useState('');
  const load = () => backend.trash(classId.value!).then((l) => { setList(l); setError(''); }, (e) => setError(messageOf(e)));
  useEffect(() => { void load(); }, [classId.value]);

  const mine = (p: Photo) => isDelegate.value || (p.authorId === me.value!.id && p.deletedBy === me.value!.id);
  const purge = async (photos: Photo[]) => {
    const ids = photos.map((p) => p.id);
    if (!(await ask({ title: `Effacer ${plural(ids.length, 'photo')} pour de bon ?`, body: 'Cette action ne peut pas être annulée.', action: 'Effacer', danger: true }))) return;
    if (await attempt(() => backend.purge(classId.value!, ids))) { await forget(ids); toast('Effacé.'); }
    await load();
  };

  return (
    <main class="page">
      <Top title="Corbeille" fallback="#/classe" />
      <p class="note">Une photo supprimée reste 30 jours ici, puis elle est effacée. {isDelegate.value ? 'Tu vois celles de toute la classe.' : 'Tu vois seulement les tiennes.'}</p>
      {error ? <Empty title="Corbeille indisponible"><p>{error || syncError.value}</p><Act run={load}>Réessayer</Act></Empty>
        : !list ? <p class="note" aria-busy="true">Chargement</p>
          : !list.length ? <Empty title="La corbeille est vide" />
            : <>
              <ul class="lines">
                {list.map((p) => (
                  <li key={p.id} class="trash-row">
                    <span class="line-pic"><Picture id={p.id} alt={`Photo de ${personName(p.authorId)}`} /></span>
                    <span class="line-text">
                      <strong>{roomById(p.roomId)?.name ?? 'Salon supprimé'}</strong>
                      <span>De {personName(p.authorId)}, supprimée par {personName(p.deletedBy)}</span>
                      <span>Effacée dans {plural(daysLeft(p.deletedAt!), 'jour')}</span>
                    </span>
                    {mine(p) && <span class="trash-acts">
                      <Act class="text-btn" run={async () => {
                        if (await attempt(() => backend.restorePhotos([p.id]))) { toast('Photo remise dans son salon.'); await Promise.all([load(), reload(p.roomId)]); }
                      }}>Remettre</Act>
                      <Act class="text-btn danger-text" run={() => purge([p])}>Effacer</Act>
                    </span>}
                  </li>
                ))}
              </ul>
              {list.filter(mine).length > 1 && <Act class="btn danger wide" run={() => purge(list.filter(mine))}>Vider la corbeille</Act>}
            </>}
    </main>
  );
}
