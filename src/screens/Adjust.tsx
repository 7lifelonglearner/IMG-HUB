import { useEffect, useRef, useState } from 'preact/hooks';
import { adjustDraft, restoreDraft, type Draft } from '../drafts';
import { attempt } from '../store';
import { detect } from '../lib/image';
import { FULL_FRAME, validCorners, type Corners } from '../lib/board';
import { Act } from '../ui/bits';

const NAMES = ['haut gauche', 'haut droit', 'bas droit', 'bas gauche'];
const INSET: Corners = [{ x: 0.06, y: 0.06 }, { x: 0.94, y: 0.06 }, { x: 0.94, y: 0.94 }, { x: 0.06, y: 0.94 }];

/** Redressement : on place quatre coins sur le tableau, l'appli fait le reste. */
export function Adjust({ d, onClose }: { d: Draft; onClose(): void }) {
  const box = useRef<HTMLDialogElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [source] = useState(() => d.original ?? d.full);
  const [url, setUrl] = useState('');
  const [corners, setCorners] = useState<Corners>(INSET);
  const [found, setFound] = useState<boolean | null>(null);
  const [contrast, setContrast] = useState(true);
  const [held, setHeld] = useState<number | null>(null);

  useEffect(() => box.current!.showModal(), []);
  useEffect(() => {
    const u = URL.createObjectURL(new Blob([source], { type: 'image/jpeg' }));
    setUrl(u);
    void detect(source).then((c) => {
      if (c) setCorners(c);
      setFound(!!c);
    }, () => setFound(false));
    return () => URL.revokeObjectURL(u);
  }, []);

  const place = (i: number, x: number, y: number) => {
    const clamp = (n: number) => Math.min(1, Math.max(0, n));
    const next = corners.map((c, k) => (k === i ? { x: clamp(x), y: clamp(y) } : c)) as Corners;
    if (validCorners(next)) setCorners(next);
  };
  const grab = useRef({ dx: 0, dy: 0 });
  const at = (e: PointerEvent) => {
    const r = area.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  // Le coin tenu tombe au centre de la loupe (112 px de large, image agrandie à 1400 px)
  const aim = (c: { x: number; y: number }) => {
    const r = area.current!.getBoundingClientRect();
    return { backgroundPosition: `${53 - c.x * 1400}px ${53 - (c.y * 1400 * r.height) / r.width}px` };
  };
  const points = corners.map((c) => `${c.x * 100},${c.y * 100}`).join(' ');
  const whole = corners === FULL_FRAME;

  return (
    <dialog ref={box} class="full adjust" aria-label="Redresser le tableau" onClose={onClose}>
      <p class="adjust-help" role="status">
        {found === null ? 'Recherche des bords du tableau' : whole ? 'Toute la photo est gardée.'
          : found ? 'Bords trouvés. Corrige les coins si besoin.' : 'Bords non trouvés. Place les quatre coins sur le tableau.'}
      </p>
      <div class="adjust-stage">
        <div class="adjust-area" ref={area}>
          {url && <img src={url} alt="Photo à redresser" draggable={false} />}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path d={`M0 0H100V100H0Z M${points.replaceAll(' ', 'L')}Z`} fill-rule="evenodd" />
            <polygon points={points} vector-effect="non-scaling-stroke" />
          </svg>
          {corners.map((c, i) => (
            <button type="button" key={NAMES[i]} class="corner" aria-label={`Coin ${NAMES[i]}`} style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%` }}
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const p = at(e); grab.current = { dx: c.x - p.x, dy: c.y - p.y }; setHeld(i); }}
              onPointerMove={(e) => { if (held === i) { const p = at(e); place(i, p.x + grab.current.dx, p.y + grab.current.dy); } }}
              onPointerUp={() => setHeld(null)} onPointerCancel={() => setHeld(null)}
              onKeyDown={(e) => {
                const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
                if (step) { e.preventDefault(); place(i, c.x + step[0] / 100, c.y + step[1] / 100); }
              }} />
          ))}
          {/* Loupe : le doigt cache le coin qu'on est en train de placer */}
          {held !== null && <span class={corners[held].x < 0.5 ? 'loupe right' : 'loupe'} aria-hidden="true"
            style={{ backgroundImage: `url(${url})`, ...aim(corners[held]) }} />}
        </div>
      </div>
      <div class="adjust-bar">
        <label><input type="checkbox" checked={contrast} onChange={(e) => setContrast(e.currentTarget.checked)} />Renforcer le contraste</label>
        <button type="button" class="text-btn" onClick={() => setCorners(whole ? INSET : FULL_FRAME)}>{whole ? 'Choisir les coins' : 'Garder toute la photo'}</button>
        {d.original && <Act class="text-btn" run={async () => { await attempt(() => restoreDraft(d.id)); box.current?.close(); }}>Revenir à l’original</Act>}
        <div class="row">
          <button type="button" class="btn quiet" onClick={() => box.current!.close()}>Annuler</button>
          <Act disabled={whole && !contrast} run={async () => {
            if (await attempt(() => adjustDraft(d.id, whole ? null : corners, contrast))) box.current?.close();
          }}>Appliquer</Act>
        </div>
      </div>
    </dialog>
  );
}
