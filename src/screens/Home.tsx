import { useEffect, useState } from 'preact/hooks';
import { activeSubjects, current, data, freshen, isDelegate, refresh, rooms, subjectById, syncError } from '../store';
import { kindLabel, type Room, type Subject } from '../backend/types';
import { matches, plural } from '../lib/text';
import { ago, fullDay } from '../lib/dates';
import { Act, Empty } from '../ui/bits';
import { Icon } from '../ui/Icon';
import { Picture } from '../ui/Picture';

export function Home() {
  const [q, setQ] = useState('');
  useEffect(freshen, []);
  const live = rooms.value.filter((r) => !r.archived && !subjectById(r.subjectId)?.archived);
  const recent = live.filter((r) => r.lastPhotoAt).sort((a, b) => b.lastPhotoAt!.localeCompare(a.lastPhotoAt!)).slice(0, 8);
  // La recherche couvre aussi les salons archivés : c'est là qu'on cherche avant un rattrapage
  const found = q.trim()
    ? rooms.value.filter((r) => matches(q, r.name, kindLabel(r.kind), r.teacher, subjectById(r.subjectId)?.name, fullDay(r.heldOn)))
    : null;

  return (
    <main class="page">
      <header class="home-head">
        <div>
          <h1>{current.value?.name}</h1>
          {current.value?.school && <p>{current.value.school}</p>}
        </div>
        <a class="icon-btn" href="#/rate" aria-label="Ce que j’ai raté"><Icon name="calendar" /></a>
        <a class="icon-btn" href="#/favoris" aria-label="Mes favoris"><Icon name="heart" /></a>
      </header>
      <label class="search">
        <Icon name="search" />
        <input type="search" placeholder="TD 2, topographie, novembre…" aria-label="Chercher un salon par nom, matière, type, prof ou date"
          value={q} onInput={(e) => setQ(e.currentTarget.value)} enterkeyhint="search" autocomplete="off" />
      </label>

      {found ? (
        <section aria-label="Résultats">
          {found.length
            ? <ul class="lines">{found.map((r) => <RoomLine key={r.id} r={r} subject />)}</ul>
            : <Empty title="Aucun salon trouvé"><p>Essaie un autre mot : nom du salon, matière, type, prof ou mois.</p></Empty>}
        </section>
      ) : !data.value ? (
        syncError.value
          ? <Empty title="La classe n’est pas encore sur ce téléphone"><p>{syncError.value}</p><Act run={refresh}>Réessayer</Act></Empty>
          : <div class="shelf" aria-busy="true">{[0, 1, 2, 3].map((i) => <span key={i} class="book ghost" />)}</div>
      ) : (
        <>
          {data.value.news.count > 0 && (
            <a class="news" href="#/rate"><span><strong>{plural(data.value.news.count, 'nouvelle photo', 'nouvelles photos')}</strong><span>Voir ce que tu as raté</span></span><Icon name="next" /></a>
          )}
          {recent.length > 0 && (
            <section>
              <h2>Derniers tableaux</h2>
              <ul class="strip">
                {recent.map((r) => (
                  <li key={r.id}>
                    <a href={`#/salon/${r.id}`}>
                      <Picture id={r.coverId!} alt="" />
                      <strong>{r.name}</strong>
                      <span>{subjectById(r.subjectId)?.name}, {ago(r.lastPhotoAt!)}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section>
            <h2>Cahiers</h2>
            {activeSubjects.value.length ? (
              <ul class="shelf">
                {activeSubjects.value.map((s) => <li key={s.id}><Book s={s} rooms={live.filter((r) => r.subjectId === s.id)} /></li>)}
              </ul>
            ) : (
              <Empty title="Aucune matière">
                {isDelegate.value
                  ? <><p>Crée la première pour que la classe puisse ranger ses photos.</p><a class="btn" href="#/matieres">Ajouter une matière</a></>
                  : <p>Un délégué doit d’abord créer les matières.</p>}
              </Empty>
            )}
          </section>
        </>
      )}
    </main>
  );
}

function Book({ s, rooms }: { s: Subject; rooms: Room[] }) {
  const photos = rooms.reduce((n, r) => n + r.count, 0);
  return (
    <a class={`book c${s.color}`} href={`#/matiere/${s.id}`}>
      <span class="label">
        <strong lang="fr">{s.name}</strong>
        <span>{photos ? plural(photos, 'photo') : 'Vide'}</span>
      </span>
    </a>
  );
}

export function RoomLine({ r, subject }: { r: Room; subject?: boolean }) {
  const s = subjectById(r.subjectId);
  return (
    <li>
      <a class="line" href={`#/salon/${r.id}`}>
        <span class={`line-pic c${s?.color ?? 8}`}>{r.coverId && <Picture id={r.coverId} alt="" />}</span>
        <span class="line-text">
          <strong>{r.name}</strong>
          <span>
            {subject && s ? `${s.name}, ` : ''}{kindLabel(r.kind)}{r.teacher ? `, ${r.teacher}` : ''}
          </span>
          <span>{r.count ? `${plural(r.count, 'photo')}, ${ago(r.lastPhotoAt!)}` : 'Encore vide'}{r.archived ? ' (archivé)' : ''}</span>
        </span>
        <Icon name="next" />
      </a>
    </li>
  );
}
