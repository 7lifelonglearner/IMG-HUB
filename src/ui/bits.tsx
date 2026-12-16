import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { back } from '../lib/route';
import { Icon, type IconName } from './Icon';
import { dismiss, toasts } from '../store';

export function Top({ title, fallback, children }: { title?: string; fallback: string; children?: ComponentChildren }) {
  return (
    <header class="top">
      <button type="button" class="icon-btn" aria-label="Retour" onClick={() => back(fallback)}><Icon name="back" /></button>
      {title && <h1>{title}</h1>}
      <span class="grow" />
      {children}
    </header>
  );
}

export function Empty({ title, children }: { title: string; children?: ComponentChildren }) {
  return (
    <div class="empty">
      <h2>{title}</h2>
      {children}
    </div>
  );
}

/** Bouton d'action qui se bloque pendant son travail, pour éviter les doubles appuis. */
export function Act({ run, children, class: cls = 'btn', icon, disabled }: {
  run(): Promise<unknown> | unknown; children: ComponentChildren; class?: string; icon?: IconName; disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" class={cls} disabled={busy || disabled} aria-busy={busy}
      onClick={async () => {
        setBusy(true);
        try { await run(); } finally { setBusy(false); }
      }}>
      {icon && <Icon name={icon} />}{children}
    </button>
  );
}

/** Formulaire : bloque le bouton pendant l'envoi et affiche l'erreur sous les champs. */
export function Form({ submit, label, children, disabled }: {
  submit(values: Record<string, string>): Promise<string | void>; label: string; children: ComponentChildren; disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <form class="form" onSubmit={async (e) => {
      e.preventDefault();
      if (busy) return;
      const values = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
      setBusy(true);
      setError('');
      const problem = await submit(values).catch((x: Error) => x.message);
      setBusy(false);
      if (problem) setError(problem);
    }}>
      {children}
      <p class="form-error" role="alert">{error}</p>
      <button class="btn wide" disabled={busy || disabled} aria-busy={busy}>{label}</button>
    </form>
  );
}

export function Password({ label, name, fresh }: { label: string; name: string; fresh?: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <div class="field">
      <label for={name}>{label}</label>
      <div class="with-btn">
        <input id={name} name={name} type={(shown ? 'text' : 'password') as 'password'} required minLength={fresh ? 8 : undefined} maxLength={72}
          autocomplete={fresh ? 'new-password' : 'current-password'} autocapitalize="none" spellcheck={false} enterkeyhint="done" />
        <button type="button" class="text-btn" aria-pressed={shown} aria-label={shown ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
          onClick={() => setShown(!shown)}>{shown ? 'Masquer' : 'Voir'}</button>
      </div>
      {fresh && <small>8 caractères au minimum.</small>}
    </div>
  );
}

export function Toasts() {
  return (
    <div class="toasts" role="status">
      {toasts.value.map((t) => (
        <div class="toast" key={t.id}>
          <span>{t.text}</span>
          {t.action && <button type="button" onClick={() => { t.action!.run(); dismiss(t.id); }}>{t.action.label}</button>}
        </div>
      ))}
    </div>
  );
}
