import { useEffect, useMemo, useState } from 'preact/hooks';
import qrcode from 'qrcode-generator';
import { appUrl, demo } from '../config';
import {
  attempt, backend, classes, classId, current, data, isDelegate, me, pickClass, refresh, refreshClasses, signOut, toast,
} from '../store';
import type { Member } from '../backend/types';
import { waiting } from '../lib/outbox';
import { drafts } from '../drafts';
import { plural, size } from '../lib/text';
import { go } from '../lib/route';
import { shareLink } from '../lib/export';
import { Act, Form, Password } from '../ui/bits';
import { Icon } from '../ui/Icon';
import { ask, Sheet } from '../ui/Sheet';
import { InstallHint } from '../ui/Install';

const LIMIT = 1e9; // 1 Go de fichiers sur l'offre gratuite de Supabase
const pretty = (code: string) => `${code.slice(0, 4)} ${code.slice(4)}`;

export function ClassPage() {
  const c = current.value!;
  const [open, setOpen] = useState<'nom' | 'motdepasse' | 'classe' | null>(null);
  const [member, setMember] = useState<Member | null>(null);
  const [bytes, setBytes] = useState<number | null>(null);
  useEffect(() => { backend.classBytes(c.id).then(setBytes, () => {}); }, [c.id, data.value]);

  const link = `${appUrl()}#/rejoindre/${c.code}`;
  const qr = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(link);
    q.make();
    return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  }, [link]);

  const rank = (m: Member) => (m.role === 'delegue' ? 0 : 1);
  const people = (data.value?.members ?? []).filter((m) => m.status === 'actif').sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'fr'));
  const excluded = (data.value?.members ?? []).filter((m) => m.status === 'exclu');
  const delegates = people.filter((m) => m.role === 'delegue').length;

  const leave = async () => {
    if (!(await ask({ title: `Quitter ${c.name} ?`, body: 'Tes photos restent dans la classe. Il te faudra le code d’invitation pour revenir.', action: 'Quitter', danger: true }))) return;
    if (await attempt(() => backend.leaveClass(c.id))) {
      await attempt(refreshClasses);
      go('#/', true);
    }
  };
  const logout = async () => {
    const n = waiting.value.length + drafts.value.length;
    if (n && !(await ask({
      title: 'Se déconnecter maintenant ?', danger: true, action: 'Me déconnecter et les perdre',
      body: `${plural(n, 'élément n’est pas encore envoyé et sera perdu', 'éléments ne sont pas encore envoyés et seront perdus')}. Attends d’avoir du réseau pour les garder.`,
    }))) return;
    await signOut();
  };

  return (
    <main class="page">
      <header class="home-head">
        <div><h1>{c.name}</h1><p>{[c.school, isDelegate.value ? 'tu es délégué' : null].filter(Boolean).join(', ')}</p></div>
        {isDelegate.value && <button type="button" class="icon-btn" aria-label="Renommer la classe" onClick={() => setOpen('classe')}><Icon name="edit" /></button>}
      </header>

      {classes.value!.length > 1 && (
        <section>
          <h2>Mes classes</h2>
          <div class="chips">{classes.value!.map((x) => (
            <button type="button" key={x.id} aria-pressed={x.id === classId.value} onClick={() => void pickClass(x.id)}>{x.name}</button>
          ))}</div>
        </section>
      )}

      <section class="invite">
        <h2>Inviter</h2>
        <div class="invite-box">
          <div class="qr" role="img" aria-label="QR code d’invitation" dangerouslySetInnerHTML={{ __html: qr }} />
          <div>
            <p class="code">{pretty(c.code)}</p>
            <p>À scanner ou à taper dans « Rejoindre ta classe ».</p>
            <button type="button" class="btn small" onClick={() => void shareLink('IMG-HUB', `Rejoins ${c.name} sur IMG-HUB avec le code ${pretty(c.code)} :`, link)
              .then((r) => r === 'copie' && toast('Invitation copiée.'), () => toast('Copie impossible ici. Dicte le code.'))}><Icon name="share" />Envoyer l’invitation</button>
          </div>
        </div>
        {isDelegate.value && (
          <Act class="text-btn" run={async () => {
            if (await ask({ title: 'Changer le code ?', body: 'L’ancien code et l’ancien QR ne marcheront plus. Les membres actuels ne sont pas touchés.', action: 'Changer le code' })) {
              if (await attempt(() => backend.renewCode(c.id))) { await attempt(refreshClasses); toast('Nouveau code actif.'); }
            }
          }}>Changer le code</Act>
        )}
      </section>

      <section>
        <h2>Gestion</h2>
        <div class="menu">
          {isDelegate.value && <a href="#/matieres"><Icon name="edit" />Matières</a>}
          {isDelegate.value && (data.value?.reports ?? 0) > 0 && <a href="#/signalements" class="danger-text"><Icon name="flag" />{plural(data.value!.reports, 'signalement')} à traiter</a>}
          <a href="#/emploi"><Icon name="calendar" />Emploi du temps</a>
          <a href="#/notifications"><Icon name="bell" />Notifications</a>
          <a href="#/corbeille"><Icon name="trash" />Corbeille</a>
          <a href="#/envois"><Icon name="upload" />Envois en attente{waiting.value.length ? ` (${waiting.value.length})` : ''}</a>
        </div>
        {bytes !== null && !demo && (
          <div class="usage">
            <p>{size(bytes)} utilisés sur 1 Go</p>
            <progress max={LIMIT} value={Math.min(bytes, LIMIT)} aria-label="Espace utilisé" />
            {bytes > LIMIT * 0.85 && <p class="warn">Bientôt plein. Branche le Drive de la classe (voir drive/LISEZMOI.md), ou vide la corbeille.</p>}
          </div>
        )}
      </section>

      <section>
        <h2>{plural(people.length, 'membre')}</h2>
        {delegates === 1 && people.length > 1 && (
          <p class="warn">Un seul délégué : s’il perd son accès, plus personne ne gère la classe.{isDelegate.value ? ' Nommes-en un deuxième : touche son nom.' : ''}</p>
        )}
        <ul class="people">
          {people.map((m) => {
            const line = <><span class="line-text"><strong>{m.name}</strong>{m.pseudo && <span>{m.pseudo}</span>}</span>{m.role === 'delegue' && <em>Délégué</em>}</>;
            return <li key={m.id}>{isDelegate.value ? <button type="button" onClick={() => setMember(m)}>{line}<Icon name="next" /></button> : <div>{line}</div>}</li>;
          })}
        </ul>
        {isDelegate.value && excluded.length > 0 && (
          <details class="old">
            <summary>{plural(excluded.length, 'personne retirée', 'personnes retirées')}</summary>
            <ul class="people">{excluded.map((m) => (
              <li key={m.id}><div><span class="line-text"><strong>{m.name}</strong></span>
                <Act class="text-btn" run={() => attempt(async () => { await backend.setExcluded(c.id, m.id, false); await refresh(); })}>Réadmettre</Act></div></li>
            ))}</ul>
          </details>
        )}
      </section>

      <section>
        <h2>Mon compte</h2>
        <div class="menu">
          <button type="button" onClick={() => setOpen('nom')}><Icon name="edit" />Mon nom : {me.value!.name}</button>
          {me.value!.pseudo && !demo && <button type="button" onClick={() => setOpen('motdepasse')}><Icon name="key" />Changer mon mot de passe</button>}
          {!demo && <a href="#/rejoindre"><Icon name="plus" />Rejoindre une autre classe</a>}
          <button type="button" onClick={() => void logout()}><Icon name="logout" />Se déconnecter</button>
          {!demo && <button type="button" class="danger-text" onClick={() => void leave()}><Icon name="close" />Quitter la classe</button>}
        </div>
      </section>
      <InstallHint signedIn />

      {member && <MemberSheet m={member} onClose={() => setMember(null)} />}
      {open === 'nom' && (
        <Sheet title="Mon nom" onClose={() => setOpen(null)}>
          <Form label="Enregistrer" submit={async (v) => {
            if (!v.name.trim()) return 'Écris ton nom.';
            await backend.renameMe(v.name);
            me.value = { ...me.value!, name: v.name.trim() };
            await refresh();
            setOpen(null);
          }}>
            <div class="field"><label for="n">Prénom et nom</label><input id="n" name="name" required maxLength={60} autocomplete="name" defaultValue={me.value!.name} /></div>
          </Form>
        </Sheet>
      )}
      {open === 'motdepasse' && (
        <Sheet title="Changer mon mot de passe" onClose={() => setOpen(null)}>
          <Form label="Changer" submit={async (v) => { await backend.changePassword(v.password); setOpen(null); toast('Mot de passe changé.'); }}>
            <Password name="password" label="Nouveau mot de passe" fresh />
          </Form>
        </Sheet>
      )}
      {open === 'classe' && (
        <Sheet title="Renommer la classe" onClose={() => setOpen(null)}>
          <Form label="Enregistrer" submit={async (v) => { await backend.renameClass(c.id, v.name, v.school); await refreshClasses(); setOpen(null); }}>
            <div class="field"><label for="cn">Nom</label><input id="cn" name="name" required minLength={2} maxLength={60} defaultValue={c.name} /></div>
            <div class="field"><label for="cs">Établissement</label><input id="cs" name="school" maxLength={80} defaultValue={c.school ?? ''} /></div>
          </Form>
        </Sheet>
      )}
    </main>
  );
}

function MemberSheet({ m, onClose }: { m: Member; onClose(): void }) {
  const id = classId.value!;
  const self = m.id === me.value!.id;
  const [code, setCode] = useState<string | null>(null);
  const change = (job: () => Promise<unknown>, done: string) => attempt(async () => {
    await job();
    // Mon propre rôle a pu changer
    await refreshClasses();
    toast(done);
    onClose();
  });
  return (
    <Sheet title={m.name} onClose={onClose}>
      {code ? (
        <>
          <p class="code">{pretty(code)}</p>
          <p>Donne ce code à {m.name}, de vive voix si possible. À l’écran de connexion : « Mot de passe oublié ». Il vaut 24 heures et une seule fois.</p>
        </>
      ) : (
        <div class="menu">
          {m.role === 'membre'
            ? <Act class="" icon="key" run={() => change(() => backend.setRole(id, m.id, 'delegue'), `${m.name} est maintenant délégué.`)}>Nommer délégué</Act>
            : <Act class="" icon="people" run={() => change(() => backend.setRole(id, m.id, 'membre'), self ? 'Tu es redevenu membre.' : `${m.name} est redevenu membre.`)}>Retirer le rôle de délégué</Act>}
          {!self && m.pseudo && <Act class="" icon="key" run={() => attempt(async () => setCode(await backend.createResetCode(id, m.id)))}>Code de secours (mot de passe oublié)</Act>}
          {!self && <Act class="danger-text" icon="close" run={async () => {
            if (await ask({ title: `Retirer ${m.name} ?`, body: 'Cette personne n’aura plus accès aux photos et ne pourra pas revenir avec le code. Ses photos restent.', action: 'Retirer de la classe', danger: true })) {
              await change(() => backend.setExcluded(id, m.id, true), `${m.name} n’a plus accès à la classe.`);
            }
          }}>Retirer de la classe</Act>}
        </div>
      )}
    </Sheet>
  );
}
