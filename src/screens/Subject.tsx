import { useEffect, useState } from 'preact/hooks';
import { data, freshen, rooms, subjectById } from '../store';
import { KINDS, type Kind } from '../backend/types';
import { plural } from '../lib/text';
import { Empty, Top } from '../ui/bits';
import { Icon } from '../ui/Icon';
import { RoomLine } from './Home';
import { RoomForm } from './RoomForm';
import { go } from '../lib/route';

export function SubjectPage({ id }: { id: string }) {
  const s = subjectById(id);
  const [kind, setKind] = useState<Kind | null>(null);
  const [adding, setAdding] = useState(false);
  useEffect(freshen, []);
  if (!s) return <main class="page"><Top title="" fallback="#/" />{data.value && <Empty title="Cette matière n’existe plus" />}</main>;

  const all = rooms.value.filter((r) => r.subjectId === id);
  const live = all.filter((r) => !r.archived), old = all.filter((r) => r.archived);
  const kinds = KINDS.filter((k) => live.some((r) => r.kind === k.id));
  const shown = live.filter((r) => !kind || r.kind === kind)
    .sort((a, b) => (b.lastPhotoAt ?? b.createdAt).localeCompare(a.lastPhotoAt ?? a.createdAt));

  return (
    <main class="page">
      <div class={`cover c${s.color}`}>
        <Top fallback="#/" />
        <div class="cover-text">
          <h1>{s.name}</h1>
          <p>{[s.teacher, plural(live.length, 'salon')].filter(Boolean).join(', ')}</p>
        </div>
      </div>
      <div class="row-between">
        {kinds.length > 1 ? (
          <div class="chips" role="group" aria-label="Filtrer par type">
            <button type="button" aria-pressed={!kind} onClick={() => setKind(null)}>Tout</button>
            {kinds.map((k) => <button type="button" key={k.id} aria-pressed={kind === k.id} onClick={() => setKind(k.id)}>{k.label}</button>)}
          </div>
        ) : <span />}
        {!s.archived && <button type="button" class="btn small" onClick={() => setAdding(true)}><Icon name="plus" />Nouveau salon</button>}
      </div>
      {shown.length
        ? <ul class="lines">{shown.map((r) => <RoomLine key={r.id} r={r} />)}</ul>
        : <Empty title="Aucun salon dans ce cahier"><p>Crée un salon pour un cours, un TD ou une correction, puis range-y tes photos.</p></Empty>}
      {old.length > 0 && (
        <details class="old">
          <summary>{plural(old.length, 'salon archivé', 'salons archivés')}</summary>
          <ul class="lines">{old.map((r) => <RoomLine key={r.id} r={r} />)}</ul>
        </details>
      )}
      {adding && <RoomForm subjectId={id} onClose={() => setAdding(false)} onDone={(r) => go(`#/salon/${r}`)} />}
    </main>
  );
}
