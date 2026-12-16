import { useEffect, useRef, useState } from 'preact/hooks';
import type { Photo } from '../backend/types';
import { attempt, backend, data, isDelegate, me, personName, reload, roomById, roomNotes, setRoomPhotos, roomPhotos, toast } from '../store';
import { longDay } from '../lib/dates';
import { back, go } from '../lib/route';
import { Icon } from '../ui/Icon';
import { Picture, VideoPlayer } from '../ui/Picture';
import { spoken } from '../lib/video';
import { Toasts } from '../ui/bits';
import { ask, Sheet } from '../ui/Sheet';
import { ExportSheet } from '../ui/ExportSheet';
import { NotesSheet, ReportSheet } from './Notes';

/** Photo en plein écran : glisser pour changer, pincer ou toucher deux fois pour zoomer, flèches au clavier. */
export function Viewer({ photos, id, base }: { photos: Photo[]; id: string; base: string }) {
  const box = useRef<HTMLDialogElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [bars, setBars] = useState(true);
  const [open, setOpen] = useState<'partager' | 'menu' | 'notes' | 'signaler' | null>(null);
  const comments = (n: string) => (roomNotes.value[photos.find((x) => x.id === n)?.roomId ?? ''] ?? []).filter((x) => x.photoId === n && x.kind === 'commentaire').length;
  const index = Math.max(0, photos.findIndex((p) => p.id === id));
  const p = photos[index];
  const favorite = data.value?.favorites.includes(p.id) ?? false;
  const editable = isDelegate.value || p.authorId === me.value?.id;
  const inRoom = base.startsWith('#/salon/');

  const show = (i: number) => photos[i] && go(`${base}/${photos[i].id}`, true);
  const nav = useRef({ index, count: photos.length, show });
  nav.current = { index, count: photos.length, show };

  useEffect(() => box.current!.showModal(), []);
  useEffect(() => gestures(strip.current!, nav, () => setBars((b) => !b)), []);
  useEffect(() => {
    strip.current!.dispatchEvent(new Event('remise'));
  }, [p.id]);

  const toggleFavorite = async () => {
    const before = data.value!;
    data.value = { ...before, favorites: favorite ? before.favorites.filter((f) => f !== p.id) : [...before.favorites, p.id] };
    if (!(await attempt(() => backend.setFavorite(p.id, !favorite)))) data.value = before;
  };
  const remove = async () => {
    if (!(await ask({ title: p.media === 'video' ? 'Supprimer cette vidéo ?' : 'Supprimer cette photo ?', body: 'Elle reste 30 jours dans la corbeille de la classe, puis elle est effacée.', action: 'Supprimer', danger: true }))) return;
    if (!(await attempt(() => backend.trashPhotos([p.id])))) return;
    const next = photos[index + 1] ?? photos[index - 1];
    if (next) go(`${base}/${next.id}`, true);
    else back(base);
    await reload(p.roomId);
    toast(p.media === 'video' ? 'Vidéo supprimée.' : 'Photo supprimée.', { label: 'Annuler', run: () => void attempt(async () => { await backend.restorePhotos([p.id]); await reload(p.roomId); }) });
  };
  /** Échange de place avec la voisine du même jour. */
  const swap = async (by: -1 | 1) => {
    const other = photos[index + by];
    const list = (roomPhotos.value[p.roomId] ?? []).map((x) => x.id === p.id ? { ...x, position: other.position } : x.id === other.id ? { ...x, position: p.position } : x)
      .sort((a, b) => a.takenOn.localeCompare(b.takenOn) || a.position - b.position);
    setRoomPhotos(p.roomId, list);
    await attempt(async () => {
      await backend.arrange([p.id], { position: other.position });
      await backend.arrange([other.id], { position: p.position });
    });
    await reload(p.roomId);
  };
  const canSwap = (by: -1 | 1) => {
    const o = photos[index + by];
    return !!o && o.takenOn === p.takenOn && (isDelegate.value || o.authorId === me.value?.id);
  };

  return (
    <dialog ref={box} class={bars ? 'full viewer' : 'full viewer bare'} aria-label={`Photo ${index + 1} sur ${photos.length}`}
      onCancel={(e) => { e.preventDefault(); back(base); }}
      onKeyDown={(e) => {
        if ((e.target as Element).closest('.sheet')) return; // on écrit un commentaire
        if (e.key === 'ArrowLeft') show(index - 1);
        if (e.key === 'ArrowRight') show(index + 1);
      }}>
      <div class="stage" ref={strip}>
        {[-1, 0, 1].map((o) => {
          const x = photos[index + o];
          return (
            <div class="slide" key={x?.id ?? `vide${o}`} data-slide={o} style={{ '--o': o }} aria-hidden={o !== 0}>
              {x && (x.media === 'video'
                ? <><Picture id={x.id} alt="" />{o === 0 && <VideoPlayer p={x} alt={`Vidéo ${index + 1} sur ${photos.length}, ${spoken(x.duration ?? 0)}, de ${personName(x.authorId)}, ${longDay(x.takenOn)}`} />}</>
                : <><Picture id={x.id} alt="" /><Picture id={x.id} size="full" alt={`Photo ${index + o + 1} sur ${photos.length}, de ${personName(x.authorId)}, ${longDay(x.takenOn)}`} /></>)}
            </div>
          );
        })}
      </div>
      <header class="viewer-top">
        <button type="button" class="icon-btn" aria-label="Fermer" onClick={() => back(base)}><Icon name="close" /></button>
        <p>{index + 1} sur {photos.length}</p>
        <button type="button" class="icon-btn" aria-label={favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'} aria-pressed={favorite} onClick={() => void toggleFavorite()}>
          <Icon name="heart" filled={favorite} />
        </button>
      </header>
      <footer class="viewer-bottom">
        <p><strong>{personName(p.authorId)}</strong><span>{longDay(p.takenOn)}{inRoom ? '' : `, ${roomById(p.roomId)?.name ?? ''}`}</span></p>
        <button type="button" class="icon-btn" aria-label="Enregistrer ou partager" onClick={() => setOpen('partager')}><Icon name="share" /></button>
        <button type="button" class="icon-btn" aria-label={`Commentaires (${comments(p.id)})`} onClick={() => setOpen('notes')}><Icon name="comment" />{comments(p.id) > 0 && <span class="count">{comments(p.id)}</span>}</button>
        <button type="button" class="icon-btn" aria-label="Autres actions sur la photo" onClick={() => setOpen('menu')}><Icon name="more" /></button>
      </footer>
      <button type="button" class="side prev icon-btn" aria-label="Photo précédente" disabled={index === 0} onClick={() => show(index - 1)}><Icon name="back" /></button>
      <button type="button" class="side icon-btn" aria-label="Photo suivante" disabled={index === photos.length - 1} onClick={() => show(index + 1)}><Icon name="next" /></button>
      <Toasts />
      {open === 'partager' && <ExportSheet photos={[p]} onClose={() => setOpen(null)} />}
      {open === 'notes' && <NotesSheet p={p} onClose={() => setOpen(null)} />}
      {open === 'signaler' && <ReportSheet p={p} onClose={() => setOpen(null)} />}
      {open === 'menu' && (
        <Sheet title={`Photo ${index + 1}`} onClose={() => setOpen(null)}>
          <div class="menu">
            <button type="button" onClick={() => setOpen('signaler')}><Icon name="flag" />Signaler aux délégués</button>
            {editable && inRoom && photos.length > 1 && <>
              <button type="button" disabled={!canSwap(-1)} onClick={() => { setOpen(null); void swap(-1); }}><Icon name="back" />Placer avant la précédente</button>
              <button type="button" disabled={!canSwap(1)} onClick={() => { setOpen(null); void swap(1); }}><Icon name="next" />Placer après la suivante</button>
            </>}
            {editable && <button type="button" class="danger-text" onClick={() => { setOpen(null); void remove(); }}><Icon name="trash" />{p.media === 'video' ? 'Supprimer la vidéo' : 'Supprimer la photo'}</button>}
          </div>
        </Sheet>
      )}
    </dialog>
  );
}

interface Nav { current: { index: number; count: number; show(i: number): void } }

/** Gestes : un doigt glisse (ou déplace l'image zoomée), deux doigts zooment. Tout passe par transform, sans re-rendu. */
function gestures(el: HTMLDivElement, nav: Nav, tap: () => void) {
  let z = 1, x = 0, y = 0, drag = 0;
  const fingers = new Map<number, { x: number; y: number }>();
  let start = { dist: 0, z: 1, cx: 0, cy: 0, x: 0, y: 0 };
  let from = { x: 0, y: 0, t: 0 }, moved = false, lastTap = 0;
  let tapTimer: ReturnType<typeof setTimeout>;

  const slide = () => el.querySelector<HTMLElement>('[data-slide="0"]');
  const paint = (smooth = false) => {
    const s = slide();
    if (!s) return;
    const w = el.clientWidth, h = el.clientHeight;
    const mx = ((z - 1) * w) / 2, my = ((z - 1) * h) / 2;
    x = Math.min(mx, Math.max(-mx, x));
    y = Math.min(my, Math.max(-my, y));
    el.classList.toggle('smooth', smooth);
    el.style.setProperty('--drag', `${drag}px`);
    s.style.setProperty('--zoom', `translate(${x}px, ${y}px) scale(${z})`);
  };
  // Photo changée : la transition en cours continue, seul le zoom repart de zéro
  const reset = () => {
    z = 1;
    x = y = drag = 0;
    el.style.setProperty('--drag', '0px');
    el.querySelectorAll<HTMLElement>('.slide').forEach((s) => s.style.removeProperty('--zoom'));
  };
  const zoomAt = (cx: number, cy: number, next: number, smooth = false) => {
    const r = el.getBoundingClientRect();
    const px = cx - r.left - r.width / 2, py = cy - r.top - r.height / 2;
    next = Math.min(6, Math.max(1, next));
    x = px - ((px - x) * next) / z;
    y = py - ((py - y) * next) / z;
    z = next;
    paint(smooth);
  };
  const pair = () => {
    const [a, b] = [...fingers.values()];
    return { dist: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
  };

  const down = (e: PointerEvent) => {
    if (e.button) return;
    // Les commandes de la vidéo (lecture, barre de temps) gardent leurs gestes
    if ((e.target as Element).closest('video')) return;
    el.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 1) { from = { x: e.clientX, y: e.clientY, t: e.timeStamp }; moved = false; }
    if (fingers.size === 2) { drag = 0; moved = true; start = { ...pair(), z, x, y }; }
  };
  const move = (e: PointerEvent) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    const dx = e.clientX - f.x, dy = e.clientY - f.y;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) {
      const p = pair();
      z = start.z; x = start.x + p.cx - start.cx; y = start.y + p.cy - start.cy;
      zoomAt(p.cx, p.cy, start.z * (p.dist / start.dist));
      return;
    }
    if (fingers.size > 2) return;
    if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > 8) moved = true;
    if (!moved) return;
    if (z > 1.01) { x += dx; y += dy; } else {
      const { index, count } = nav.current;
      drag = e.clientX - from.x;
      if ((drag > 0 && index === 0) || (drag < 0 && index === count - 1)) drag /= 3; // résistance au bout
    }
    paint();
  };
  const up = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId)) return;
    if (fingers.size) {
      const [rest] = fingers.values();
      from = { ...rest, t: e.timeStamp };
      return;
    }
    if (z < 1.05 && z !== 1) { z = 1; x = y = 0; }
    if (drag) {
      const speed = drag / Math.max(1, e.timeStamp - from.t);
      const step = Math.abs(drag) > el.clientWidth / 4 || Math.abs(speed) > 0.4 ? -Math.sign(drag) : 0;
      const to = nav.current.index + step;
      drag = 0;
      paint(true);
      if (step && to >= 0 && to < nav.current.count) nav.current.show(to);
      return;
    }
    if (moved || e.type === 'pointercancel') return paint(true);
    if (e.timeStamp - lastTap < 300) {
      clearTimeout(tapTimer);
      lastTap = 0;
      zoomAt(e.clientX, e.clientY, z > 1.01 ? 1 : 2.5, true);
    } else {
      lastTap = e.timeStamp;
      tapTimer = setTimeout(tap, 300);
    }
  };
  const wheel = (e: WheelEvent) => {
    if ((e.target as Element).closest('video')) return;
    e.preventDefault();
    zoomAt(e.clientX, e.clientY, z * Math.exp(-e.deltaY / 300));
  };

  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', wheel, { passive: false });
  el.addEventListener('remise', reset);
  return () => clearTimeout(tapTimer);
}
