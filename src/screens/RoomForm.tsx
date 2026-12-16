import { useState } from 'preact/hooks';
import { KINDS, type Kind, type Room } from '../backend/types';
import { activeSubjects, attempt, backend, refresh, rooms, subjectById, toast } from '../store';
import { newRoom } from '../drafts';
import { isoDay } from '../lib/dates';
import { similar } from '../lib/text';
import { Form } from '../ui/bits';
import { Sheet } from '../ui/Sheet';

/** Création ou modification d'un salon. `onDone` reçoit l'identifiant du salon choisi. */
export function RoomForm({ room, subjectId, onClose, onDone }: {
  room?: Room; subjectId?: string; onClose(): void; onDone?(roomId: string): void;
}) {
  const [subject, setSubject] = useState(room?.subjectId ?? subjectId ?? activeSubjects.value[0]?.id ?? '');
  const [name, setName] = useState(room?.name ?? '');
  const [kind, setKind] = useState<Kind>(room?.kind ?? 'cours');
  const close = rooms.value.filter((r) => r.id !== room?.id && !r.archived && r.subjectId === subject && name.trim() && similar(r.name, name));
  const choices = activeSubjects.value.some((s) => s.id === subject) || !subject
    ? activeSubjects.value : [subjectById(subject)!, ...activeSubjects.value];

  return (
    <Sheet title={room ? 'Modifier le salon' : 'Nouveau salon'} onClose={onClose}>
      <Form label={room ? 'Enregistrer' : 'Créer le salon'} disabled={!subject} submit={async (v) => {
        if (!v.name.trim()) return 'Donne un nom au salon.';
        const draft = {
          id: room?.id ?? crypto.randomUUID(), subjectId: v.subject, name: v.name.trim(), kind,
          teacher: v.teacher.trim() || null, heldOn: v.date || isoDay(),
        };
        if (room) {
          if (!(await attempt(() => backend.updateRoom(draft)))) return;
          await refresh();
          toast('Salon modifié.');
        } else await newRoom(draft);
        onDone?.(draft.id);
        onClose();
      }}>
        <div class="field">
          <label for="r-name">Nom du salon</label>
          <input id="r-name" name="name" required maxLength={80} autocomplete="off" enterkeyhint="done" autofocus={!room}
            placeholder="TD 2, contraintes effectives" value={name} onInput={(e) => setName(e.currentTarget.value)} />
        </div>
        {!room && close.length > 0 && (
          <div class="warn" role="status">
            <p>{close.length > 1 ? 'Ces salons se ressemblent.' : 'Ce salon existe peut-être déjà.'} Tu peux t’en servir :</p>
            {close.slice(0, 3).map((r) => (
              <button type="button" class="btn quiet small" key={r.id} onClick={() => { onDone?.(r.id); onClose(); }}>{r.name}</button>
            ))}
          </div>
        )}
        <fieldset class="chips">
          <legend>Type</legend>
          {KINDS.map((k) => <button type="button" key={k.id} aria-pressed={kind === k.id} onClick={() => setKind(k.id)}>{k.label}</button>)}
        </fieldset>
        <div class="field">
          <label for="r-subject">Matière</label>
          <select id="r-subject" name="subject" value={subject} onChange={(e) => setSubject(e.currentTarget.value)}>
            {choices.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div class="two">
          <div class="field">
            <label for="r-teacher">Prof</label>
            <input id="r-teacher" name="teacher" key={room ? 'fixe' : subject} maxLength={60} autocomplete="off"
              defaultValue={room ? room.teacher ?? '' : subjectById(subject)?.teacher ?? ''} placeholder="Facultatif" />
          </div>
          <div class="field">
            <label for="r-date">Date du cours</label>
            <input id="r-date" name="date" type="date" required defaultValue={room?.heldOn ?? isoDay()} />
          </div>
        </div>
      </Form>
    </Sheet>
  );
}
