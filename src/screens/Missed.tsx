import { useEffect, useState } from 'preact/hooks';
import type { Photo } from '../backend/types';
import { attempt, backend, classId, data, refresh, roomById, subjectById, toast } from '../store';
import { isoDay, shortDay } from '../lib/dates';
import { messageOf } from '../lib/errors';
import { plural } from '../lib/text';
import { Act, Empty, Top } from '../ui/bits';
import { Icon } from '../ui/Icon';
import { Picture } from '../ui/Picture';

type Period = { kind: 'nouveau' } | { kind: 'depuis'; day: string };

/** Ce que j'ai raté : les photos pas encore vues, ou tout ce qui a été pris depuis une date. */
export function Missed() {
  const [period, setPeriod] = useState<Period>({ kind: 'nouveau' });
  const [list, setList] = useState<Photo[] | null>(null);
  const [error, setError] = useState('');
  const [openedAt] = useState(() => new Date().toISOString());
  const seenAt = data.value?.news.seenAt;
  const week = isoDay(Date.now() - 7 * 864e5);

  const load = async () => {
    if (period.kind === 'nouveau' && !seenAt) return;
    setError('');
    try {
      setList(await backend.photosSince(classId.value!, period.kind === 'nouveau' ? { publishedAfter: seenAt! } : { takenFrom: period.day }));
    } catch (e) {
      setError(messageOf(e));
    }
  };
  useEffect(() => { setList(null); void load(); }, [JSON.stringify(period), seenAt]);

  const groups = new Map<string, Photo[]>();
  for (const p of list ?? []) groups.set(p.roomId, [...(groups.get(p.roomId) ?? []), p]);

  return (
    <main class="page">
      <Top title="Ce que j’ai raté" fallback="#/" />
      <div class="chips" role="group" aria-label="Période">
        <button type="button" aria-pressed={period.kind === 'nouveau'} onClick={() => setPeriod({ kind: 'nouveau' })}>Pas encore vu</button>
        <button type="button" aria-pressed={period.kind === 'depuis' && period.day === week} onClick={() => setPeriod({ kind: 'depuis', day: week })}>7 derniers jours</button>
        <label class={period.kind === 'depuis' && period.day !== week ? 'chip-date on' : 'chip-date'}>
          {period.kind === 'depuis' && period.day !== week ? `Depuis le ${shortDay(period.day)}` : 'J’étais absent depuis'}
          <input type="date" aria-label="Absent depuis le" max={isoDay()} onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* déjà ouvert */ } }}
            onChange={(e) => e.currentTarget.value && setPeriod({ kind: 'depuis', day: e.currentTarget.value })} />
        </label>
      </div>
      {error ? <Empty title="Liste indisponible"><p>{error}</p><Act run={load}>Réessayer</Act></Empty>
        : !list ? <p class="note" aria-busy="true">Chargement</p>
          : !list.length ? <Empty title={period.kind === 'nouveau' ? 'Tu es à jour' : 'Rien depuis cette date'}>{period.kind === 'nouveau' && <p>Pour rattraper une absence, choisis une date au-dessus.</p>}</Empty>
            : <>
              {[...groups].map(([id, photos]) => {
                const room = roomById(id), subject = subjectById(room?.subjectId);
                return (
                  <section key={id}>
                    <h2><a href={`#/salon/${id}`}><i class={`dot c${subject?.color ?? 8}`} />{room?.name ?? 'Salon'}</a></h2>
                    <p class="note">{subject?.name}, {plural(photos.length, 'photo')}</p>
                    <ul class="grid wide-grid">{photos.map((p) => (
                      <li key={p.id}><a class="cell" href={`#/salon/${id}/${p.id}`} aria-label={`Photo du ${shortDay(p.takenOn)} dans ${room?.name}`}><Picture id={p.id} alt="" /></a></li>
                    ))}</ul>
                  </section>
                );
              })}
              {period.kind === 'nouveau' && (
                <Act class="btn wide" run={() => attempt(async () => { await backend.markSeen(classId.value!, openedAt); await refresh(); toast('Tout est marqué comme vu.'); })}>
                  <Icon name="check" />J’ai tout vu
                </Act>
              )}
            </>}
    </main>
  );
}
