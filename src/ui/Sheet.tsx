import type { ComponentChildren } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { Icon } from './Icon';
import { Toasts } from './bits';

interface SheetProps {
  title: string;
  onClose(): void;
  children: ComponentChildren;
}

/** Volet qui monte du bas sur téléphone, fenêtre centrée sur PC. Se ferme avec Échap, « Retour » ou un appui dehors. */
export function Sheet({ title, onClose, children }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const alive = useRef(true);
  useEffect(() => {
    const d = ref.current!;
    alive.current = true;
    d.showModal();
    // Safari ne connaît pas closedby="any"
    let pressed = false;
    const outside = (e: PointerEvent) => {
      if ((e.target as Element).closest('dialog') !== d) return false; // geste dans un écran ouvert par-dessus
      const r = d.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const down = (e: PointerEvent) => { pressed = outside(e); };
    const up = (e: PointerEvent) => { if (pressed && outside(e)) d.close(); };
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      d.addEventListener('pointerdown', down);
      d.addEventListener('pointerup', up);
    }
    return () => {
      // Volet remplacé par un autre : ce n'est pas une fermeture par la personne
      alive.current = false;
      d.close();
    };
  }, []);
  return (
    // @ts-ignore closedby : attribut récent, inconnu des types
    <dialog ref={ref} class="sheet" closedby="any" aria-labelledby={id} onClose={() => alive.current && onClose()}>
      <header class="sheet-head">
        <h1 id={id}>{title}</h1>
        <button type="button" class="icon-btn" aria-label="Fermer" onClick={() => ref.current!.close()}>
          <Icon name="close" />
        </button>
      </header>
      <div class="sheet-body">{children}</div>
      {/* un message affiché derrière le volet serait invisible */}
      <Toasts />
    </dialog>
  );
}

// ------------------------------------------------------------------ Confirmation

interface Question {
  title: string;
  body: string;
  action: string;
  danger?: boolean;
  done(yes: boolean): void;
}
const question = signal<Question | null>(null);

export const ask = (q: Omit<Question, 'done'>) =>
  new Promise<boolean>((done) => {
    question.value = { ...q, done };
  });

export function Confirm() {
  const q = question.value;
  if (!q) return null;
  return <ConfirmBox key={q.title} q={q} />;
}
function ConfirmBox({ q }: { q: Question }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [answer] = useState({ yes: false });
  useEffect(() => ref.current!.showModal(), []);
  const close = () => {
    question.value = null;
    q.done(answer.yes);
  };
  return (
    <dialog ref={ref} class="sheet confirm" aria-labelledby="q-titre" aria-describedby="q-texte" onClose={close}>
      <h1 id="q-titre">{q.title}</h1>
      <p id="q-texte">{q.body}</p>
      <div class="row-end">
        <button type="button" class="btn quiet" autofocus onClick={() => ref.current!.close()}>Annuler</button>
        <button type="button" class={q.danger ? 'btn danger' : 'btn'}
          onClick={() => { answer.yes = true; ref.current!.close(); }}>{q.action}</button>
      </div>
    </dialog>
  );
}
