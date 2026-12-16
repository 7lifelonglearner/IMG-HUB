import { useState } from 'preact/hooks';
import type { Slot } from '../backend/types';
import { activeSubjects, attempt, backend, classId, data, isDelegate, refresh, subjectById } from '../store';
import { DAYS, overlaps, slotAt } from '../lib/timetable';
import { Act, Empty, Form, Top } from '../ui/bits';
import { Icon } from '../ui/Icon';
import { Sheet } from '../ui/Sheet';

export function Timetable() {
  const [adding, setAdding] = useState(false);
  const slots = data.value?.slots ?? [];
  const now = slotAt(slots, new Date());
  const days = DAYS.map((name, i) => ({ name, list: slots.filter((s) => s.weekday === i + 1) })).filter((d) => d.list.length);

  return (
    <main class="page">
      <Top title="Emploi du temps" fallback="#/classe">
        {isDelegate.value && <button type="button" class="btn small" onClick={() => setAdding(true)}><Icon name="plus" />Ajouter</button>}
      </Top>
      <p class="note">Quand tu prends une photo pendant un cours, l’appli propose directement sa matière.</p>
      {!days.length && <Empty title="Emploi du temps vide">{isDelegate.value ? <p>Ajoute les créneaux de la semaine, une seule fois.</p> : <p>Un délégué doit d’abord le remplir.</p>}</Empty>}
      {days.map((d) => (
        <section key={d.name}>
          <h2>{d.name}</h2>
          <ul class="people">{d.list.map((s) => {
            const subject = subjectById(s.subjectId);
            return (
              <li key={s.id}><div>
                <i class={`dot big c${subject?.color ?? 8}`} />
                <span class="line-text"><strong>{subject?.name}</strong><span>{s.starts} à {s.ends}</span></span>
                {now?.id === s.id && <em>En cours</em>}
                {isDelegate.value && <Act class="icon-btn" run={() => attempt(async () => { await backend.deleteSlot(s.id); await refresh(); })}>
                  <Icon name="trash" /><span class="sr">Retirer {subject?.name}, {d.name} {s.starts}</span></Act>}
              </div></li>
            );
          })}</ul>
        </section>
      ))}
      {adding && <SlotForm slots={slots} onClose={() => setAdding(false)} />}
    </main>
  );
}

function SlotForm({ slots, onClose }: { slots: Slot[]; onClose(): void }) {
  const last = slots.at(-1);
  return (
    <Sheet title="Ajouter un créneau" onClose={onClose}>
      <Form label="Ajouter" submit={async (v) => {
        const s: Slot = { id: crypto.randomUUID(), subjectId: v.subject, weekday: Number(v.day), starts: v.starts, ends: v.ends };
        if (s.ends <= s.starts) return 'La fin doit être après le début.';
        const clash = slots.find((x) => overlaps(x, s));
        if (clash) return `Ce créneau chevauche ${subjectById(clash.subjectId)?.name} (${clash.starts} à ${clash.ends}).`;
        await backend.addSlot(classId.value!, s);
        await refresh();
        onClose();
      }}>
        <div class="field"><label for="t-subject">Matière</label>
          <select id="t-subject" name="subject" required>{activeSubjects.value.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <div class="field"><label for="t-day">Jour</label>
          <select id="t-day" name="day" defaultValue={String(last?.weekday ?? 1)}>{DAYS.map((d, i) => <option key={d} value={i + 1}>{d}</option>)}</select></div>
        <div class="two">
          <div class="field"><label for="t-start">Début</label><input id="t-start" name="starts" type="time" required defaultValue="08:00" /></div>
          <div class="field"><label for="t-end">Fin</label><input id="t-end" name="ends" type="time" required defaultValue="10:00" /></div>
        </div>
      </Form>
    </Sheet>
  );
}
