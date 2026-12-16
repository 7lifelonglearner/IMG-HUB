import { useEffect, useRef, useState } from 'preact/hooks';
import { addFiles, addVideo, countLabel, dateDrafts, drafts, heavy, loadDrafts, moveDraft, preparing, publish, removeDraft, rotateDraft, target, type Draft } from '../drafts';
import { apercu } from '../config';
import { attempt, data, nowSubject, online, roomById, rooms, subjectById, takeShared, toast } from '../store';
import { isoDay, longDay } from '../lib/dates';
import { size } from '../lib/text';
import { messageOf } from '../lib/errors';
import { clock, compress, recorderMime, spoken, VIDEO } from '../lib/video';
import { VideoRecorder } from './VideoRecorder';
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
  const [filming, setFilming] = useState(false);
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
        <Empty title="Rien à publier">
          <p>Photographie le tableau page après page, ou filme une explication de 3 minutes au plus : tu choisiras le salon à la fin.</p>
        </Empty>
      ) : (
        <ul class="tray">
          {list.map((d, i) => (
            <li key={d.id}>
              <button type="button" class="cell" aria-label={d.media === 'video' ? `Vidéo ${i + 1}, ${spoken(d.duration ?? 0)}, voir` : `Photo ${i + 1}, voir et corriger`} onClick={() => setLooking(d.id)}>
                <span class="pic"><img src={d.url} alt="" /></span><span class="num">{i + 1}</span>{d.blurry && <span class="flou">Floue ?</span>}
                {d.media === 'video' && <span class="duree"><Icon name="play" filled />{clock(d.duration ?? 0)}</span>}
              </button>
            </li>
          ))}
          {Array.from({ length: busy }, (_, i) => <li key={`b${i}`}><span class="cell" role="status" aria-label="Photo en préparation"><span class="pic loading" /></span></li>)}
        </ul>
      )}

      <div class="sources">
        <button type="button" class="btn" onClick={() => pick('camera')}><Icon name="camera" />{list.length ? 'Photo suivante' : 'Photographier'}</button>
        {!apercu && <button type="button" class="btn quiet" onClick={() => setCamera(true)}><Icon name="burst" />Rafale</button>}
        <button type="button" class="btn quiet" onClick={() => (apercu || !recorderMime() ? pick('video') : setFilming(true))}><Icon name="video" />Vidéo</button>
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
              {busy > 0 ? 'Préparation en cours' : room ? `Publier ${countLabel(list)}` : 'Choisir le salon'}
            </Act>
          </div>
        </section>
      )}

      {creating && now && <RoomForm subjectId={now.id} onClose={() => setCreating(false)} onDone={(id) => (target.value = id)} />}
      {choosing && <RoomPicker title="Ranger dans" onClose={() => setChoosing(false)} onPick={(id) => (target.value = id)} />}
      {camera && <Camera onClose={() => setCamera(false)} />}
      {filming && <VideoRecorder onClose={() => setFilming(false)} />}
      {heavy.value.length > 0 && <Lighten key={heavy.value[0].file.name + heavy.value[0].file.size} />}
      {looked && <DraftSheet d={looked} onClose={() => setLooking(null)} />}
    </main>
  );
}

function DraftSheet({ d, onClose }: { d: Draft; onClose(): void }) {
  const [url, setUrl] = useState('');
  const video = d.media === 'video';
  useEffect(() => {
    const u = URL.createObjectURL(new Blob([d.full], { type: d.mime ?? 'image/jpeg' }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [d.full]);
  const [adjusting, setAdjusting] = useState(false);
  const i = drafts.value.findIndex((x) => x.id === d.id), n = drafts.value.length;
  return (
    <Sheet title={`${video ? 'Vidéo' : 'Photo'} ${i + 1} sur ${n}`} onClose={onClose}>
      {url && (video
        ? <video class="draft-full" src={url} controls playsInline preload="metadata" aria-label="Aperçu de la vidéo" />
        : <img class="draft-full" src={url} alt="Aperçu de la photo" />)}
      {video && <p class="note">{spoken(d.duration ?? 0)}, {size(d.full.byteLength)}.</p>}
      {d.blurry && <p class="warn">Cette photo semble floue. Zoome pour vérifier, et reprends-la si tu n’arrives pas à lire.</p>}
      {!video && <button type="button" class="btn quiet wide" onClick={() => setAdjusting(true)}><Icon name="crop" />{d.original ? 'Modifier le redressement' : 'Redresser et éclaircir'}</button>}
      {adjusting && <Adjust d={d} onClose={() => setAdjusting(false)} />}
      <div class="tools">
        {!video && <Act class="tool" icon="rotate" run={() => attempt(() => rotateDraft(d.id))}>Tourner</Act>}
        <Act class="tool" icon="back" disabled={i === 0} run={() => moveDraft(d.id, -1)}>Avancer</Act>
        <Act class="tool" icon="next" disabled={i === n - 1} run={() => moveDraft(d.id, 1)}>Reculer</Act>
        <Act class="tool" icon="trash" run={async () => { onClose(); await removeDraft(d.id); }}>Retirer</Act>
      </div>
    </Sheet>
  );
}

/**
 * Vidéo trop lourde (ou en HEVC, illisible sur Android) : réencodée sur le
 * téléphone avant l'envoi. Elle est relue en temps réel, donc ça prend sa durée.
 */
function Lighten() {
  const { file, duration, hevc } = heavy.value[0];
  const [ratio, setRatio] = useState<number | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const next = () => { heavy.value = heavy.value.slice(1); };
  const estimate = (duration * (VIDEO.videoBps + VIDEO.audioBps)) / 8;
  useEffect(() => () => ctl.current?.abort(), []);
  const start = () => {
    const c = new AbortController();
    ctl.current = c;
    setRatio(0);
    // Pas d'attente avant compress : Safari exige que la lecture parte de l'appui
    compress(file, setRatio, c.signal)
      .then(async (b) => { await addVideo(b, duration, file.lastModified); toast(`Vidéo allégée : ${size(b.size)} au lieu de ${size(file.size)}.`); next(); })
      .catch((e) => { if (e?.code !== 'ANNULE') toast(messageOf(e)); setRatio(null); });
  };
  return (
    <Sheet title={hevc && file.size <= VIDEO.maxBytes ? 'Vidéo à convertir' : 'Vidéo trop lourde'} onClose={() => { ctl.current?.abort(); next(); }}>
      {ratio === null ? (
        <>
          <p>{hevc && file.size <= VIDEO.maxBytes
            ? 'Cette vidéo d’iPhone est au format HEVC, que les téléphones Android ne savent pas lire.'
            : `Cette vidéo pèse ${size(file.size)} pour ${spoken(duration)}.`} Je la convertis à environ {size(estimate)} avant l’envoi.</p>
          <p class="note">Ça prend {spoken(duration)}. Garde l’appli ouverte et l’écran allumé.</p>
          <div class="stack">
            <button type="button" class="btn wide" onClick={start}>Convertir la vidéo</button>
            <button type="button" class="btn quiet wide" onClick={next}>Ne pas l’ajouter</button>
          </div>
        </>
      ) : (
        <>
          <p>Conversion : {Math.round(ratio * 100)} %</p>
          <progress max={1} value={ratio} aria-label="Conversion de la vidéo" />
          <button type="button" class="btn quiet wide" onClick={() => ctl.current?.abort()}>Annuler</button>
        </>
      )}
    </Sheet>
  );
}
