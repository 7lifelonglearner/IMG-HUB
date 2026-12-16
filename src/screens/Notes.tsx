import { useEffect, useState } from 'preact/hooks';
import type { Note, Photo } from '../backend/types';
import { addNote, attempt, backend, classId, isDelegate, loadNotes, me, personName, refresh, roomById, roomNotes, toast } from '../store';
import { ago } from '../lib/dates';
import { messageOf } from '../lib/errors';
import { Act, Empty, Form, Top } from '../ui/bits';
import { Sheet } from '../ui/Sheet';
import { Picture } from '../ui/Picture';

const canResolve = (n: Note, photoAuthor?: string | null) =>
  isDelegate.value || n.authorId === me.value?.id || (!!photoAuthor && photoAuthor === me.value?.id);

/** Commentaires d'une photo. */
export function NotesSheet({ p, onClose }: { p: Photo; onClose(): void }) {
  const all = (roomNotes.value[p.roomId] ?? []).filter((n) => n.photoId === p.id);
  const comments = all.filter((n) => n.kind === 'commentaire');
  const unreadable = all.filter((n) => n.kind === 'illisible' && !n.resolved);
  const [key, setKey] = useState(0);
  useEffect(() => { void loadNotes(p.roomId); }, [p.id]);
  return (
    <Sheet title="Commentaires" onClose={onClose}>
      {unreadable.map((n) => (
        <div class="warn" key={n.id}><p>{personName(n.authorId) === 'Toi' ? 'Tu as signalé' : `${personName(n.authorId)} a signalé`} que la photo est illisible.</p>
          {canResolve(n, p.authorId) && <Act class="text-btn" run={() => attempt(async () => { await backend.resolveNote(n.id, true); await loadNotes(p.roomId); })}>C’est réglé</Act>}</div>
      ))}
      {comments.length ? (
        <ul class="notes">{comments.map((n) => (
          <li key={n.id}>
            <p class="note"><strong>{personName(n.authorId)}</strong>, {ago(n.createdAt)}
              {(isDelegate.value || n.authorId === me.value?.id) && <Act class="text-btn danger-text" run={() => attempt(async () => { await backend.deleteNote(n.id); await loadNotes(p.roomId); })}>Supprimer</Act>}</p>
            <p>{n.body}</p>
          </li>
        ))}</ul>
      ) : <p class="note">Aucun commentaire. Pose une question ou signale une erreur, par exemple « erreur de signe ligne 3 ».</p>}
      <Form key={key} label="Publier" submit={async (v) => {
        if (!v.body.trim()) return 'Écris quelque chose.';
        if (await addNote(p.roomId, { kind: 'commentaire', photoId: p.id, roomId: null, body: v.body })) setKey(key + 1);
      }}>
        <div class="field"><label for="n-body">Ton commentaire</label><textarea id="n-body" name="body" rows={2} maxLength={500} required /></div>
      </Form>
      {!unreadable.some((n) => n.authorId === me.value?.id) && p.authorId !== me.value?.id && (
        <Act class="text-btn" run={async () => { if (await addNote(p.roomId, { kind: 'illisible', photoId: p.id, roomId: null, body: '' })) toast(`${personName(p.authorId)} est prévenu.`); }}>Je n’arrive pas à lire cette photo</Act>
      )}
    </Sheet>
  );
}

const REASONS = ['On voit un visage', 'Épreuve en cours', 'Le prof n’est pas d’accord', 'Sans rapport avec le cours'];
export function ReportSheet({ p, onClose }: { p: Photo; onClose(): void }) {
  return (
    <Sheet title="Signaler cette photo" onClose={onClose}>
      <p>Seuls les délégués voient ton signalement.</p>
      <div class="menu">{REASONS.map((r) => (
        <Act class="" key={r} run={async () => { if (await addNote(p.roomId, { kind: 'signalement', photoId: p.id, roomId: null, body: r })) { toast('Signalement envoyé aux délégués.'); onClose(); } }}>{r}</Act>
      ))}</div>
    </Sheet>
  );
}

/** « Il manque une photo » : demande adressée à ceux qui ont photographié ce cours. */
export function MissingSheet({ roomId, onClose }: { roomId: string; onClose(): void }) {
  return (
    <Sheet title="Il manque une photo" onClose={onClose}>
      <Form label="Demander à la classe" submit={async (v) => {
        if (!v.body.trim()) return 'Décris ce qui manque.';
        if (await addNote(roomId, { kind: 'manque', photoId: null, roomId, body: v.body })) { toast('Demande publiée dans le salon.'); onClose(); }
      }}>
        <div class="field"><label for="m-body">Qu’est-ce qui manque ?</label>
          <input id="m-body" name="body" maxLength={200} required autocomplete="off" placeholder="La fin de l’exercice 3" /></div>
      </Form>
    </Sheet>
  );
}

export function Requests({ roomId }: { roomId: string }) {
  const open = (roomNotes.value[roomId] ?? []).filter((n) => n.kind === 'manque' && !n.resolved);
  return <>{open.map((n) => (
    <div class="warn request" key={n.id}>
      <p>{personName(n.authorId) === 'Toi' ? 'Tu cherches' : `${personName(n.authorId)} cherche`} : {n.body}</p>
      {canResolve(n) && <Act class="text-btn" run={() => attempt(async () => { await backend.resolveNote(n.id, true); await loadNotes(roomId); })}>C’est trouvé</Act>}
    </div>
  ))}</>;
}

export function Reports() {
  const [list, setList] = useState<(Note & { roomId: string })[] | null>(null);
  const [error, setError] = useState('');
  const load = () => backend.openReports(classId.value!).then((l) => { setList(l); setError(''); }, (e) => setError(messageOf(e)));
  useEffect(() => { void load(); }, []);
  if (!isDelegate.value) return <main class="page"><Top title="Signalements" fallback="#/classe" /><Empty title="Réservé aux délégués" /></main>;
  return (
    <main class="page">
      <Top title="Signalements" fallback="#/classe" />
      {error ? <Empty title="Liste indisponible"><p>{error}</p><Act run={load}>Réessayer</Act></Empty>
        : !list ? <p class="note" aria-busy="true">Chargement</p>
          : !list.length ? <Empty title="Aucun signalement à traiter" />
            : <ul class="lines">{list.map((n) => (
              <li key={n.id} class="trash-row">
                <a class="line-pic" href={`#/salon/${n.roomId}/${n.photoId}`} aria-label="Voir la photo"><Picture id={n.photoId!} alt="" /></a>
                <span class="line-text"><strong>{n.body}</strong><span>{roomById(n.roomId)?.name}, {ago(n.createdAt)}</span><span>Signalé par {personName(n.authorId)}</span></span>
                <span class="trash-acts">
                  <Act class="text-btn danger-text" run={() => attempt(async () => { await backend.trashPhotos([n.photoId!]); await backend.resolveNote(n.id, true).catch(() => {}); toast('Photo mise à la corbeille.'); await Promise.all([load(), refresh()]); })}>Supprimer la photo</Act>
                  <Act class="text-btn" run={() => attempt(async () => { await backend.resolveNote(n.id, true); await Promise.all([load(), refresh()]); })}>Garder</Act>
                </span>
              </li>
            ))}</ul>}
    </main>
  );
}
