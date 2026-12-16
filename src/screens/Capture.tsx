import { useEffect, useState } from 'preact/hooks';
import { addFiles, dateDrafts, drafts, loadDrafts, moveDraft, preparing, publish, removeDraft, rotateDraft, target, type Draft } from '../drafts';
import { apercu } from '../config';
import { attempt, data, nowSubject, online, roomById, rooms, subjectById, takeShared } from '../store';
import { isoDay, longDay } from '../lib/dates';
import { plural } from '../lib/text';
import { Act, Empty, Top } from '../ui/bits';
import { Icon } from '../ui/Icon';
import { Sheet } from '../ui/Sheet';
import { pick } from '../ui/capture';
import { RoomPicker } from './RoomPicker';
import { Camera } from './Camera';
import { Adjust } from './Adjust';
import { RoomForm } from './RoomForm';

export function Capture() {
  const [choosing, setChoosing] = useState(false);
  const [camera, setCamera] = useState(false);
  const [looking, setLooking] = useState<string | null>(null);
  useEffect(() => {
    void (async () => {
      await loadDrafts();
      const shared = await takeShared();
      if (shared.length) await addFiles(shared, true);
    })();
  }, []);

  const list = drafts.value, busy = preparing.value;
  const room = roomById(target.value ?? undefined);
  const subject = subjectById(room?.subjectId);
  const days = [...new Set(list.map((d) => d.takenOn))].sort();
  // Pendant un cours : le salon d'aujourd'hui dans cette matière, sinon on propose d'en créer un
  const now = target.value ? undefined : nowSubject();
  const today = now && rooms.value.find((r) => r.subjectId === now.id && !r.archived && (r.heldOn === isoDay() || (r.lastPhotoAt && isoDay(new Date(r.lastPhotoAt)) === isoDay())));
  useEffect(() => { if (today && !target.value) target.value = today.id; }, [today?.id, data.value === null]);
  const [creating, setCreating] = useState(false);
  const looked = list.find((d) => d.id === looking);

  return (
    <main class="page capture">
      <Top title="À publier" fallback="#/" />
      {list.length + busy === 0 ? (
        <Empty title="Aucune photo prise">
          <p>Photographie le tableau page après page : tu choisiras le salon à la fin.</p>
        </Empty>
      ) : (
        <ul class="tray">
          {list.map((d, i) => (
            <li key={d.id}>
              <button type="button" class="cell" aria-label={`Photo ${i + 1}, voir et corriger`} onClick={() => setLooking(d.id)}>
                <span class="pic"><img src={d.url} alt="" /></span><span class="num">{i + 1}</span>{d.blurry && <span class="flou">Floue ?</span>}
              </button>
            </li>
          ))}
          {Array.from({ length: busy }, (_, i) => <li key={`b${i}`}><span class="cell" role="status" aria-label="Photo en préparation"><span class="pic loading" /></span></li>)}
        </ul>
      )}

      <div class="sources">
        <button type="button" class="btn" onClick={() => pick('camera')}><Icon name="camera" />{list.length ? 'Photo suivante' : 'Photographier'}</button>
        {!apercu && <button type="button" class="btn quiet" onClick={() => setCamera(true)}><Icon name="burst" />Rafale</button>}
        <button type="button" class="btn quiet" onClick={() => pick('gallery')}><Icon name="gallery" />Galerie</button>
      </div>

      {list.length > 0 && (
        <section class="dest">
          <button type="button" class="choose" onClick={() => setChoosing(true)}>
            <span class={`line-pic c${subject?.color ?? 8}`} />
            <span class="line-text">
              <span>Ranger dans</span>
              <strong>{room ? room.name : 'Choisis un salon'}</strong>
              {subject && <span>{subject.name}</span>}
            </span>
            <Icon name="next" />
          </button>
          {!room && now && (
            <div class="warn now"><p>Cours en ce moment : <strong>{now.name}</strong></p>
              <button type="button" class="btn small" onClick={() => setCreating(true)}><Icon name="plus" />Créer le salon du jour</button></div>
          )}
          {room?.archived && <p class="warn">Ce salon est archivé. Choisis-en un autre.</p>}
          <label class="date-row">
            <span>{days.length > 1 ? `${days.length} dates différentes, gardées telles quelles` : `Séance du ${longDay(days[0])}`}</span>
            <Icon name="calendar" />
            <input type="date" aria-label="Mettre toutes les photos à cette date" value={days.length === 1 ? days[0] : ''} max={isoDay(Date.now() + 864e5)}
              // Sur PC, seul le petit calendrier ouvrirait le choix de date
              onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* déjà ouvert */ } }}
              onChange={(e) => e.currentTarget.value && void dateDrafts(e.currentTarget.value)} />
          </label>
          {!online.value && <p class="note">Pas de réseau : les photos partiront toutes seules quand tu ouvriras l’appli avec du réseau.</p>}
          <div class="publish">
            <Act class="btn wide big" disabled={room?.archived || busy > 0} run={() => (room ? attempt(publish) : setChoosing(true))}>
              {busy > 0 ? 'Préparation des photos' : room ? `Publier ${plural(list.length, 'photo')}` : 'Choisir le salon'}
            </Act>
          </div>
        </section>
      )}

      {creating && now && <RoomForm subjectId={now.id} onClose={() => setCreating(false)} onDone={(id) => (target.value = id)} />}
      {choosing && <RoomPicker title="Ranger dans" onClose={() => setChoosing(false)} onPick={(id) => (target.value = id)} />}
      {camera && <Camera onClose={() => setCamera(false)} />}
      {looked && <DraftSheet d={looked} onClose={() => setLooking(null)} />}
    </main>
  );
}

function DraftSheet({ d, onClose }: { d: Draft; onClose(): void }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const u = URL.createObjectURL(new Blob([d.full], { type: 'image/jpeg' }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [d.full]);
  const [adjusting, setAdjusting] = useState(false);
  const i = drafts.value.findIndex((x) => x.id === d.id), n = drafts.value.length;
  return (
    <Sheet title={`Photo ${i + 1} sur ${n}`} onClose={onClose}>
      {url && <img class="draft-full" src={url} alt="Aperçu de la photo" />}
      {d.blurry && <p class="warn">Cette photo semble floue. Zoome pour vérifier, et reprends-la si tu n’arrives pas à lire.</p>}
      <button type="button" class="btn quiet wide" onClick={() => setAdjusting(true)}><Icon name="crop" />{d.original ? 'Modifier le redressement' : 'Redresser et éclaircir'}</button>
      {adjusting && <Adjust d={d} onClose={() => setAdjusting(false)} />}
      <div class="tools">
        <Act class="tool" icon="rotate" run={() => attempt(() => rotateDraft(d.id))}>Tourner</Act>
        <Act class="tool" icon="back" disabled={i === 0} run={() => moveDraft(d.id, -1)}>Avancer</Act>
        <Act class="tool" icon="next" disabled={i === n - 1} run={() => moveDraft(d.id, 1)}>Reculer</Act>
        <Act class="tool" icon="trash" run={async () => { onClose(); await removeDraft(d.id); }}>Retirer</Act>
      </div>
    </Sheet>
  );
}
