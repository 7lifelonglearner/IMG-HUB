import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  attempt, backend, classId, data, isDelegate, loadNotes, loadRoom, roomNotes, me, pendingIn, personName, reload, refresh, roomById, roomPhotos,
  subjectById, syncError, toast,
} from '../store';
import { kindLabel, type Photo } from '../backend/types';
import { appUrl } from '../config';
import { dayNumber, fullDay, longDay, monthShort } from '../lib/dates';
import { plural } from '../lib/text';
import { go } from '../lib/route';
import { shareLink } from '../lib/export';
import { arrived, sending, type OutItem } from '../lib/outbox';
import { Act, Empty, Top } from '../ui/bits';
import { Icon } from '../ui/Icon';
import { PendingPicture, Picture } from '../ui/Picture';
import { ask, Sheet } from '../ui/Sheet';
import { ExportSheet } from '../ui/ExportSheet';
import { pick } from '../ui/capture';
import { RoomForm } from './RoomForm';
import { RoomPicker } from './RoomPicker';
import { MissingSheet, Requests } from './Notes';
import { keep, keptIds, unkeep } from '../lib/photos';
import { messageOf } from '../lib/errors';
import { clock, spoken } from '../lib/video';

type Open = 'menu' | 'modifier' | 'pdf' | 'deplacer' | 'date' | 'partager' | 'manque' | 'garder' | null;

export function RoomPage({ id }: { id: string }) {
  const room = roomById(id);
  const photos = roomPhotos.value[id];
  const pending = pendingIn(id);
  const [open, setOpen] = useState<Open>(null);
  const [author, setAuthor] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string> | null>(null);

  const [kept, setKept] = useState<Set<string>>(new Set());
  useEffect(() => { void loadRoom(id); void loadNotes(id); void keptIds().then(setKept); }, [id]);
  // Les vidéos ne se téléchargent pas pour le hors connexion : trop lourdes
  const stills = (photos ?? []).filter((p) => p.media !== 'video');
  const keptHere = stills.filter((p) => kept.has(p.id)).length;

  const authors = useMemo(() => [...new Set((photos ?? []).map((p) => p.authorId))], [photos]);
  const shown = useMemo(() => (photos ?? []).filter((p) => !author || p.authorId === author), [photos, author]);

  if (!room) {
    return <main class="page"><Top title="" fallback="#/" />{data.value && <Empty title="Ce salon n’existe plus"><a class="btn" href="#/">Voir les cahiers</a></Empty>}</main>;
  }
  const subject = subjectById(room.subjectId);
  const canEdit = isDelegate.value || room.createdBy === me.value?.id;
  const days = [...new Set([...shown.map((p) => p.takenOn), ...(author ? [] : pending.map((p) => p.photo!.takenOn))])].sort();
  const chosen = shown.filter((p) => selected?.has(p.id));
  const mine = chosen.every((p) => isDelegate.value || p.authorId === me.value?.id);

  const toggle = (pid: string) => {
    const next = new Set(selected);
    if (!next.delete(pid)) next.add(pid);
    setSelected(next);
  };
  const remove = async () => {
    const ids = chosen.map((p) => p.id);
    if (!(await ask({
      title: `Supprimer ${plural(ids.length, 'photo')} ?`, danger: true, action: 'Supprimer',
      body: 'Elles restent 30 jours dans la corbeille de la classe, puis elles sont effacées.',
    }))) return;
    if (await attempt(() => backend.trashPhotos(ids))) {
      setSelected(null);
      await reload(id);
      toast(`${plural(ids.length, 'photo supprimée', 'photos supprimées')}.`, {
        label: 'Annuler', run: () => void attempt(async () => { await backend.restorePhotos(ids); await reload(id); }),
      });
    }
  };
  const arrange = async (change: { roomId?: string; takenOn?: string }, message: string) => {
    const ids = chosen.map((p) => p.id);
    const done = await attempt(async () => {
      if (change.roomId) await arrived(change.roomId);
      await backend.arrange(ids, change);
    });
    if (done) toast(message);
    setSelected(null);
    await reload(id, ...(change.roomId ? [change.roomId] : []));
  };

  return (
    <main class="page room">
      {selected ? (
        <header class="top select-top">
          <button type="button" class="icon-btn" aria-label="Quitter la sélection" onClick={() => setSelected(null)}><Icon name="close" /></button>
          <h1>{chosen.length ? plural(chosen.length, 'photo choisie', 'photos choisies') : 'Choisis des photos'}</h1>
          <span class="grow" />
          <button type="button" class="text-btn" onClick={() => setSelected(new Set(chosen.length === shown.length ? [] : shown.map((p) => p.id)))}>
            {chosen.length === shown.length ? 'Aucune' : 'Toutes'}
          </button>
        </header>
      ) : (
        <Top fallback={subject ? `#/matiere/${subject.id}` : '#/'}>
          {shown.length > 0 && <button type="button" class="icon-btn" aria-label="Exporter en PDF" onClick={() => setOpen('pdf')}><Icon name="pdf" /></button>}
          <button type="button" class="icon-btn" aria-label="Autres actions sur le salon" onClick={() => setOpen('menu')}><Icon name="more" /></button>
        </Top>
      )}

      <div class="room-title">
        <h1>{room.name}</h1>
        <p>
          <i class={`dot c${subject?.color ?? 8}`} />{subject?.name}, {kindLabel(room.kind)}{room.teacher ? `, ${room.teacher}` : ''}
        </p>
        {photos && keptHere > 0 && <p class="note">{keptHere === stills.length ? (stills.length < photos.length ? 'Photos disponibles hors connexion, les vidéos demandent du réseau.' : 'Disponible hors connexion.') : `Hors connexion : ${keptHere} photos sur ${stills.length}. Complète depuis le menu.`}</p>}
        {room.archived && <p class="note">Salon archivé : on peut le consulter, mais plus y ajouter de photos.</p>}
      </div>

      {!selected && <Requests roomId={id} />}
      {authors.length > 1 && !selected && (
        <div class="chips" role="group" aria-label="Filtrer par auteur">
          <button type="button" aria-pressed={!author} onClick={() => setAuthor(null)}>Tout le monde</button>
          {authors.map((a) => <button type="button" key={a} aria-pressed={author === a} onClick={() => setAuthor(a)}>{personName(a)}</button>)}
        </div>
      )}

      {days.length > 0 ? (
        <div class="sheet-page">
          {days.map((day) => (
            <section class="day" key={day} aria-label={longDay(day)}>
              <h2 title={fullDay(day)}><span>{dayNumber(day)}</span>{monthShort(day)}</h2>
              <ul class="grid">
                {shown.filter((p) => p.takenOn === day).map((p) => (
                  <li key={p.id}><Cell p={p} index={shown.indexOf(p)} total={shown.length} selected={selected} toggle={toggle} start={() => setSelected(new Set([p.id]))} roomId={id} /></li>
                ))}
                {!author && pending.filter((i) => i.photo!.takenOn === day).map((i) => <li key={i.id}><Waiting i={i} /></li>)}
              </ul>
            </section>
          ))}
        </div>
      ) : photos ? (
        <Empty title="Ce salon est vide">
          {!room.archived && <>
            <p>Photographie le tableau, ou importe les photos que tu as déjà.</p>
            <div class="row">
              <button type="button" class="btn" onClick={() => pick('camera', id)}><Icon name="camera" />Photographier</button>
              <button type="button" class="btn quiet" onClick={() => pick('gallery', id)}><Icon name="gallery" />Galerie</button>
            </div>
          </>}
        </Empty>
      ) : syncError.value ? (
        <Empty title="Photos pas encore chargées"><p>{syncError.value}</p><Act run={() => loadRoom(id)}>Réessayer</Act></Empty>
      ) : <p class="note" aria-busy="true">Chargement des photos</p>}

      {selected && chosen.length > 0 && (
        <div class="action-bar" role="toolbar" aria-label="Actions sur la sélection">
          <button type="button" onClick={() => setOpen('partager')}><Icon name="share" />Partager</button>
          <button type="button" disabled={!mine} onClick={() => setOpen('deplacer')}><Icon name="move" />Déplacer</button>
          <button type="button" disabled={!mine} onClick={() => setOpen('date')}><Icon name="calendar" />Date</button>
          <button type="button" disabled={!mine} onClick={() => void remove()}><Icon name="trash" />Supprimer</button>
          {!mine && <small>Déplacer, dater et supprimer : seulement tes photos.</small>}
        </div>
      )}

      {open === 'menu' && (
        <Sheet title={room.name} onClose={() => setOpen(null)}>
          <div class="menu">
            {shown.length > 0 && <button type="button" onClick={() => { setOpen(null); setSelected(new Set()); }}><Icon name="check" />Choisir des photos</button>}
            {shown.length > 0 && <button type="button" onClick={() => setOpen('pdf')}><Icon name="pdf" />Exporter en PDF</button>}
            {!room.archived && <button type="button" onClick={() => { setOpen(null); pick('gallery', id); }}><Icon name="gallery" />Importer depuis la galerie</button>}
            {stills.length > 0 && keptHere < stills.length && <button type="button" onClick={() => setOpen('garder')}><Icon name="download" />Télécharger pour lire hors connexion</button>}
            {keptHere > 0 && <button type="button" onClick={() => { setOpen(null); void attempt(async () => { await unkeep(photos!.map((p) => p.id)); setKept(await keptIds()); toast('Place libérée sur ce téléphone.'); }); }}><Icon name="close" />Retirer du téléphone</button>}
            <button type="button" onClick={() => setOpen('manque')}><Icon name="comment" />Il manque une photo</button>
            <button type="button" onClick={() => {
              setOpen(null);
              void shareLink(room.name, `${subject?.name} : ${room.name}.`, `${appUrl()}#/salon/${id}`)
                .then((r) => r === 'copie' && toast('Lien copié.'), () => toast('Copie impossible ici.'));
            }}><Icon name="link" />Partager le lien du salon</button>
            {canEdit && <button type="button" onClick={() => setOpen('modifier')}><Icon name="edit" />Modifier le salon</button>}
            {isDelegate.value && (
              <button type="button" onClick={() => {
                setOpen(null);
                void attempt(async () => { await backend.archiveRoom(id, !room.archived); await refresh(); toast(room.archived ? 'Salon rouvert.' : 'Salon archivé.'); });
              }}><Icon name="archive" />{room.archived ? 'Rouvrir le salon' : 'Archiver le salon'}</button>
            )}
            {canEdit && room.count === 0 && !pending.length && (
              <button type="button" class="danger-text" onClick={async () => {
                setOpen(null);
                const done = await attempt(() => backend.deleteRoom(id).catch((e) => {
                  throw e.code === 'UTILISE' ? Object.assign(e, { message: 'Ce salon a encore des photos dans la corbeille.' }) : e;
                }));
                if (done) { go(subject ? `#/matiere/${subject.id}` : '#/', true); await refresh(); toast('Salon supprimé.'); }
              }}><Icon name="trash" />Supprimer le salon vide</button>
            )}
          </div>
        </Sheet>
      )}
      {open === 'manque' && <MissingSheet roomId={id} onClose={() => setOpen(null)} />}
      {open === 'garder' && <KeepSheet photos={stills} onClose={() => { setOpen(null); void keptIds().then(setKept); }} />}
      {open === 'modifier' && <RoomForm room={room} onClose={() => setOpen(null)} />}
      {open === 'pdf' && <ExportSheet roomId={id} photos={shown} onClose={() => setOpen(null)} />}
      {open === 'partager' && <ExportSheet photos={chosen} onClose={() => setOpen(null)} />}
      {open === 'deplacer' && (
        <RoomPicker title="Déplacer vers" except={id} onClose={() => setOpen(null)}
          onPick={(to) => void arrange({ roomId: to }, `${plural(chosen.length, 'photo déplacée', 'photos déplacées')} dans « ${roomById(to)?.name} ».`)} />
      )}
      {open === 'date' && (
        <Sheet title="Changer la date" onClose={() => setOpen(null)}>
          <form class="form" onSubmit={(e) => {
            e.preventDefault();
            const day = new FormData(e.currentTarget).get('d') as string;
            setOpen(null);
            void arrange({ takenOn: day }, 'Date changée.');
          }}>
            <div class="field">
              <label for="d">Séance du</label>
              <input id="d" name="d" type="date" required defaultValue={chosen[0]?.takenOn} />
            </div>
            <button class="btn wide">Enregistrer</button>
          </form>
        </Sheet>
      )}
    </main>
  );
}

function Cell({ p, index, total, selected, toggle, start, roomId }: {
  p: Photo; index: number; total: number; selected: Set<string> | null; toggle(id: string): void; start(): void; roomId: string;
}) {
  const notes = (roomNotes.value[roomId] ?? []).filter((n) => n.photoId === p.id);
  const label = `${p.media === 'video' ? `Vidéo de ${spoken(p.duration ?? 0)}` : 'Photo'} ${index + 1} sur ${total}, de ${personName(p.authorId)}`;
  if (selected) {
    const on = selected.has(p.id);
    return (
      <button type="button" class="cell" aria-pressed={on} aria-label={label} onClick={() => toggle(p.id)}>
        <Picture id={p.id} alt="" />{p.media === 'video' && <span class="duree"><Icon name="play" filled />{clock(p.duration ?? 0)}</span>}<span class="tick">{on && <Icon name="check" />}</span>
      </button>
    );
  }
  let timer: ReturnType<typeof setTimeout>;
  let held = false;
  const cancel = () => clearTimeout(timer);
  return (
    <a class="cell" href={`#/salon/${roomId}/${p.id}`} aria-label={label} draggable={false}
      // Appui long : passe en sélection, comme dans la galerie du téléphone
      onPointerDown={(e) => { if (e.pointerType !== 'mouse') timer = setTimeout(() => { held = true; start(); }, 450); }}
      onPointerUp={cancel} onPointerCancel={cancel} onPointerMove={(e) => { if (Math.hypot(e.movementX, e.movementY) > 6) cancel(); }}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => held && e.preventDefault()}>
      <Picture id={p.id} alt="" />
      {p.media === 'video' && <span class="duree"><Icon name="play" filled />{clock(p.duration ?? 0)}</span>}
      {notes.some((n) => n.kind === 'illisible' && !n.resolved) ? <span class="flou">Illisible</span>
        : notes.some((n) => n.kind === 'commentaire') && <span class="badge"><Icon name="comment" /></span>}
    </a>
  );
}

function KeepSheet({ photos, onClose }: { photos: Photo[]; onClose(): void }) {
  const [done, setDone] = useState(0);
  const stopped = useRef(false);
  useEffect(() => {
    keep(backend, classId.value!, photos.map((p) => p.id), setDone, () => stopped.current).then((missing) => {
      if (missing < 0) return;
      toast(missing ? `${plural(missing, 'photo manque', 'photos manquent')}. Réessaie avec du réseau.` : 'Salon disponible hors connexion.');
      onClose();
    }, (e) => { toast(e instanceof DOMException ? 'Le téléphone n’a plus assez de place.' : messageOf(e)); onClose(); });
    return () => { stopped.current = true; };
  }, []);
  return (
    <Sheet title="Téléchargement" onClose={onClose}>
      <p>{done} sur {plural(photos.length, 'photo')}</p>
      <progress max={photos.length} value={done} aria-label="Téléchargement" />
    </Sheet>
  );
}

const Waiting = ({ i }: { i: OutItem }) => (
  <a class="cell waiting" href="#/envois" aria-label={sending.value === i.id ? 'Photo en cours d’envoi' : 'Photo en attente d’envoi'}>
    <PendingPicture id={i.id} alt="" /><span class="badge"><Icon name="upload" /></span>
  </a>
);
