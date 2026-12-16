import { useEffect, useState } from 'preact/hooks';
import { activeSubjects, freshen, nowSubject, rooms } from '../store';
import { kindLabel } from '../backend/types';
import { matches } from '../lib/text';
import { Sheet } from '../ui/Sheet';
import { Icon } from '../ui/Icon';
import { RoomForm } from './RoomForm';

/** Choix d'un salon, pour ranger un envoi ou déplacer des photos. */
export function RoomPicker({ title, except, onClose, onPick }: {
  title: string; except?: string; onClose(): void; onPick(roomId: string): void;
}) {
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState<string | null>(null);
  useEffect(freshen, []);
  const live = rooms.value.filter((r) => !r.archived && r.id !== except);
  if (adding !== null) {
    return <RoomForm subjectId={adding || undefined} onClose={() => setAdding(null)} onDone={(id) => { onPick(id); onClose(); }} />;
  }
  // Le cours en ce moment passe en premier
  const now = nowSubject();
  const ordered = now ? [now, ...activeSubjects.value.filter((s) => s.id !== now.id)] : activeSubjects.value;
  const groups = ordered.map((s) => ({
    s, list: live.filter((r) => r.subjectId === s.id && (!q.trim() || matches(q, s.name, r.name, kindLabel(r.kind), r.teacher)))
      .sort((a, b) => (b.lastPhotoAt ?? b.createdAt).localeCompare(a.lastPhotoAt ?? a.createdAt)),
  })).filter((g) => g.list.length || !q.trim());

  return (
    <Sheet title={title} onClose={onClose}>
      <label class="search">
        <Icon name="search" />
        <input type="search" aria-label="Chercher un salon" placeholder="Chercher un salon" value={q} onInput={(e) => setQ(e.currentTarget.value)} autocomplete="off" />
      </label>
      {groups.map(({ s, list }) => (
        <section class="pick-group" key={s.id}>
          <header>
            <h2><i class={`dot c${s.color}`} />{s.name}{s.id === now?.id && <em>En cours</em>}</h2>
            <button type="button" class="text-btn" aria-label={`Nouveau salon en ${s.name}`} onClick={() => setAdding(s.id)}>Nouveau salon</button>
          </header>
          {list.map((r) => (
            <button type="button" class="pick" key={r.id} onClick={() => { onPick(r.id); onClose(); }}>
              <strong>{r.name}</strong><span>{kindLabel(r.kind)}</span>
            </button>
          ))}
        </section>
      ))}
      {!groups.length && <p class="note">{q.trim() ? 'Aucun salon ne correspond.' : 'Aucune matière. Un délégué doit d’abord en créer une.'}</p>}
    </Sheet>
  );
}
