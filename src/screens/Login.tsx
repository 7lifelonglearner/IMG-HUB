import { useEffect, useState } from 'preact/hooks';
import { config, demo } from '../config';
import { backend, me, sessionLost, signedIn, toast } from '../store';
import { route } from '../lib/route';
import { PSEUDO, pseudoOf } from '../lib/text';
import { Form, Password } from '../ui/bits';
import { Logo } from '../ui/Logo';
import { InstallHint } from '../ui/Install';

type Mode = 'entrer' | 'creer' | 'oubli';

const Pseudo = ({ fresh }: { fresh?: boolean }) => (
  <div class="field">
    <label for="pseudo">Pseudo</label>
    <input id="pseudo" name="pseudo" required autocomplete="username" autocapitalize="none" spellcheck={false} enterkeyhint="next"
      maxLength={60} defaultValue={fresh ? '' : me.value?.pseudo ?? ''} />
    {fresh && <small>Il te servira à te connecter. Exemple : awa.ndiaye</small>}
  </div>
);

export function Login() {
  const invite = route.value[0] === 'rejoindre' ? route.value[1] : undefined;
  const [mode, setMode] = useState<Mode>(invite && !me.value ? 'creer' : 'entrer');
  const [invited, setInvited] = useState<string | null>(null);

  useEffect(() => {
    if (invite) backend.classPreview(invite).then(setInvited, () => {});
  }, [invite]);

  if (demo) {
    return (
      <main class="gate">
        <Logo />
        <h1>IMG-HUB</h1>
        <p>Les photos du tableau de toute la classe, rangées par matière et par cours.</p>
        <p class="note">Mode essai : la classe est fictive et tout reste sur cet appareil.</p>
        <Form label="Entrer dans la classe d’essai" submit={async (v) => signedIn(await backend.signUp('', '', v.name.trim() || 'Toi'))}>
          <div class="field">
            <label for="name">Ton prénom</label>
            <input id="name" name="name" autocomplete="given-name" maxLength={60} enterkeyhint="go" />
          </div>
        </Form>
      </main>
    );
  }

  return (
    <main class="gate">
      <Logo />
      <h1>{mode === 'creer' ? 'Créer ton compte' : mode === 'oubli' ? 'Nouveau mot de passe' : 'IMG-HUB'}</h1>
      {sessionLost.value && mode === 'entrer'
        ? <p class="note">Ta session a expiré. Reconnecte-toi : tes photos en attente sont gardées.</p>
        : invited ? <p>Tu es invité dans la classe <strong>{invited}</strong>.</p>
          : mode === 'entrer' && <p>Les photos du tableau de toute la classe, rangées par matière et par cours.</p>}

      {mode === 'entrer' && (
        <Form key="entrer" label="Se connecter" submit={async (v) => signedIn(await backend.signIn(v.pseudo, v.password))}>
          <Pseudo />
          <Password name="password" label="Mot de passe" />
        </Form>
      )}
      {mode === 'creer' && (
        <Form key="creer" label="Créer mon compte" submit={async (v) => {
          if (!PSEUDO.test(pseudoOf(v.pseudo))) return 'Pseudo invalide : 3 à 24 lettres, chiffres, points ou tirets.';
          await signedIn(await backend.signUp(v.pseudo, v.password, v.name));
        }}>
          <div class="field">
            <label for="name">Prénom et nom</label>
            <input id="name" name="name" required autocomplete="name" maxLength={60} enterkeyhint="next" />
            <small>C’est le nom affiché sous tes photos.</small>
          </div>
          <Pseudo fresh />
          <Password name="password" label="Mot de passe" fresh />
        </Form>
      )}
      {mode === 'oubli' && (
        <Form key="oubli" label="Changer le mot de passe" submit={async (v) => {
          if (!(await backend.useResetCode(v.pseudo, v.code, v.password))) {
            return 'Pseudo ou code incorrect, ou code périmé. Demande un nouveau code à ton délégué.';
          }
          toast('Mot de passe changé.');
          await signedIn(await backend.signIn(v.pseudo, v.password));
        }}>
          <p class="note">Demande à un délégué un code de secours : page Classe, ton nom, « Code de secours ». Il vaut 24 heures.</p>
          <Pseudo />
          <div class="field">
            <label for="code">Code de secours</label>
            <input id="code" name="code" required autocomplete="one-time-code" autocapitalize="characters" spellcheck={false} maxLength={12} />
          </div>
          <Password name="password" label="Nouveau mot de passe" fresh />
        </Form>
      )}

      {config.google && mode !== 'oubli' && (
        <button type="button" class="btn quiet wide" onClick={() => void backend.signInGoogle()}>Continuer avec Google</button>
      )}
      <div class="gate-links">
        {mode !== 'entrer' && <button type="button" class="text-btn" onClick={() => setMode('entrer')}>J’ai déjà un compte</button>}
        {mode !== 'creer' && <button type="button" class="text-btn" onClick={() => setMode('creer')}>Créer un compte</button>}
        {mode !== 'oubli' && <button type="button" class="text-btn" onClick={() => setMode('oubli')}>Mot de passe oublié</button>}
      </div>
      <InstallHint />
    </main>
  );
}
