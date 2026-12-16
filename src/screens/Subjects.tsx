import { useState } from 'preact/hooks';
import type { Subject } from '../backend/types';
import { attempt, backend, classId, isDelegate, refresh, rooms, subjects, toast } from '../store';
import { plural, similar } from '../lib/text';
import { Act, Empty, Form, Top } from '../ui/bits';
import { Icon } from '../ui/Icon';
import { Sheet } from '../ui/Sheet';

export const COLORS = ['Bleu', 'Rouge', 'Vert', 'Jaune', 'Violet', 'Orange', 'Bleu ciel', 'Rose', 'Ardoise', 'Marron'];

export function SubjectsPage() {
  const [edit, setEdit] = useState<Subject | 'new' | null>(null);
  if (!isDelegate.value) return <main class="page"><Top title="Matières" fallback="#/classe" /><Empty title="Réservé aux délégués" /></main>;
  const live = subjects.value.filter((s) => !s.archived), old = subjects.value.filter((s) => s.archived);

  const move = (s: Subject, by: -1 | 1) => attempt(async () => {
    const list = [...live];
    const i = list.indexOf(s);
    [list[i], list[i + by]] = [list[i + by], list[i]];
    // Renumérote tout ce qui a changé : deux positions peuvent être égales
    await Promise.all(list.map((x, n) => x.position !== n && backend.saveSubject(classId.value!, { ...x, position: n }, false)));
    await refresh();
  });

  return (
    <main class="page">
      <Top title="Matières" fallback="#/classe">
        <button type="button" class="btn small" onClick={() => setEdit('new')}><Icon name="plus" />Ajouter</button>
      </Top>
      <ul class="people">
        {live.map((s, i) => (
          <li key={s.id} class="subject-row">
            <button type="button" onClick={() => setEdit(s)}>
              <i class={`dot big c${s.color}`} />
              <span class="line-text"><strong>{s.name}</strong><span>{[s.teacher, plural(rooms.value.filter((r) => r.subjectId === s.id).length, 'salon')].filter(Boolean).join(', ')}</span></span>
            </button>
            <Act class="icon-btn up" disabled={i === 0} run={() => move(s, -1)}><Icon name="back" /><span class="sr">Monter {s.name}</span></Act>
            <Act class="icon-btn down" disabled={i === live.length - 1} run={() => move(s, 1)}><Icon name="back" /><span class="sr">Descendre {s.name}</span></Act>
          </li>
        ))}
      </ul>
      {!live.length && <Empty title="Aucune matière"><p>Ajoute la première pour que la classe puisse créer ses salons.</p></Empty>}
      {old.length > 0 && (
        <details class="old"><summary>{plural(old.length, 'matière archivée', 'matières archivées')}</summary>
          <ul class="people">{old.map((s) => (
            <li key={s.id}><div><i class={`dot big c${s.color}`} /><span class="line-text"><strong>{s.name}</strong></span>
              <Act class="text-btn" run={() => attempt(async () => { await backend.saveSubject(classId.value!, { ...s, archived: false }, false); await refresh(); })}>Rouvrir</Act></div></li>
          ))}</ul>
        </details>
      )}
      {edit && <SubjectForm s={edit === 'new' ? null : edit} next={live.length} onClose={() => setEdit(null)} />}
    </main>
  );
}

function SubjectForm({ s, next, onClose }: { s: Subject | null; next: number; onClose(): void }) {
  const [color, setColor] = useState(s?.color ?? next % 10);
  const [name, setName] = useState(s?.name ?? '');
  const twin = subjects.value.find((x) => x.id !== s?.id && similar(x.name, name));
  const used = !!s && rooms.value.some((r) => r.subjectId === s.id);
  const save = (x: Subject, isNew: boolean, done: string) => attempt(async () => {
    await backend.saveSubject(classId.value!, x, isNew);
    await refresh();
    toast(done);
    onClose();
  });
  return (
    <Sheet title={s ? 'Modifier la matière' : 'Nouvelle matière'} onClose={onClose}>
      <Form label={s ? 'Enregistrer' : 'Ajouter la matière'} submit={async (v) => {
        if (!v.name.trim()) return 'Donne un nom à la matière.';
        await save({
          id: s?.id ?? crypto.randomUUID(), name: v.name.trim(), teacher: v.teacher.trim() || null, color,
          position: s?.position ?? next, archived: s?.archived ?? false,
        }, !s, s ? 'Matière modifiée.' : 'Matière ajoutée.');
      }}>
        <div class="field"><label for="s-name">Nom</label>
          <input id="s-name" name="name" required maxLength={60} autocomplete="off" value={name} onInput={(e) => setName(e.currentTarget.value)} /></div>
        {twin && <p class="warn" role="status">« {twin.name} » existe déjà{twin.archived ? ' (archivée)' : ''}. Vérifie que ce n’est pas la même matière.</p>}
        <div class="field"><label for="s-teacher">Prof</label>
          <input id="s-teacher" name="teacher" maxLength={60} autocomplete="off" defaultValue={s?.teacher ?? ''} placeholder="Repris dans chaque nouveau salon" /></div>
        <fieldset class="swatches"><legend>Couleur du cahier</legend>
          {COLORS.map((c, i) => <button type="button" key={c} class={`c${i}`} aria-label={c} aria-pressed={color === i} onClick={() => setColor(i)}>{color === i && <Icon name="check" />}</button>)}
        </fieldset>
      </Form>
      {s && (
        <div class="menu">
          <Act class="" icon="archive" run={() => save({ ...s, archived: true }, false, 'Matière archivée. Ses salons restent consultables par la recherche.')}>Archiver la matière</Act>
          {!used && <Act class="danger-text" icon="trash" run={() => attempt(async () => { await backend.deleteSubject(s.id); await refresh(); toast('Matière supprimée.'); onClose(); })}>Supprimer la matière vide</Act>}
        </div>
      )}
    </Sheet>
  );
}
