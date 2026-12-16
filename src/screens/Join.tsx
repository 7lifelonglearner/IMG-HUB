import { useState } from 'preact/hooks';
import { backend, classes, me, pickClass, refreshClasses, signOut, syncError, toast } from '../store';
import { go, route } from '../lib/route';
import { Act, Form } from '../ui/bits';

/** Les matières du L3 Génie civil, proposées à la création. Le délégué coche ce qu'il garde. */
const PRESET = [
  'Théorie des poutres', 'Mécanique des sols', 'Mécanique des milieux continus', 'Lois de comportement', 'Analyse',
  'Algèbre linéaire', 'Topographie', 'Systèmes constructifs et sécurité', 'Informatique', 'Anglais',
];

const enter = async (id: string) => {
  await refreshClasses();
  await pickClass(id);
  go('#/', true);
};

export function Join() {
  const code = route.value[0] === 'rejoindre' ? route.value[1] ?? '' : '';
  const [creating, setCreating] = useState(false);
  const first = !classes.value?.length;

  if (first && classes.value === null) {
    return (
      <main class="gate">
        <h1>{syncError.value ? 'Classe introuvable pour l’instant' : 'Chargement de ta classe'}</h1>
        {syncError.value && <><p>{syncError.value}</p><Act run={refreshClasses}>Réessayer</Act></>}
      </main>
    );
  }

  return (
    <main class="gate">
      <h1>{creating ? 'Créer la classe' : 'Rejoindre ta classe'}</h1>
      {creating ? (
        <Form label="Créer la classe" submit={async (v) => {
          const subjects = PRESET.filter((s) => v[`m-${s}`]);
          await enter(await backend.createClass(v.name, v.school, subjects));
          toast('Classe créée. Invite maintenant les autres depuis la page Classe.');
        }}>
          <div class="field">
            <label for="cname">Nom de la classe</label>
            <input id="cname" name="name" required minLength={2} maxLength={60} placeholder="L3 Génie civil" />
          </div>
          <div class="field">
            <label for="cschool">Établissement</label>
            <input id="cschool" name="school" maxLength={80} placeholder="UFR SI, Thiès" />
          </div>
          <fieldset class="checks">
            <legend>Matières de départ</legend>
            {PRESET.map((s) => <label key={s}><input type="checkbox" name={`m-${s}`} defaultChecked />{s}</label>)}
            <small>Tu pourras en ajouter, les renommer ou les archiver ensuite.</small>
          </fieldset>
          <Rules />
        </Form>
      ) : (
        <Form label="Rejoindre" submit={async (v) => enter(await backend.joinClass(v.code))}>
          <div class="field">
            <label for="code">Code d’invitation</label>
            <input id="code" name="code" class="code-input" required defaultValue={code} autocomplete="off" autocapitalize="characters"
              spellcheck={false} maxLength={12} enterkeyhint="go" />
            <small>8 signes, donnés par un délégué.</small>
          </div>
          <Rules />
        </Form>
      )}
      <div class="gate-links">
        <button type="button" class="text-btn" onClick={() => setCreating(!creating)}>
          {creating ? 'J’ai un code d’invitation' : 'Créer une nouvelle classe'}
        </button>
        {first
          ? <button type="button" class="text-btn" onClick={() => void signOut()}>Changer de compte ({me.value?.name})</button>
          : <button type="button" class="text-btn" onClick={() => go('#/', true)}>Annuler</button>}
      </div>
    </main>
  );
}

const Rules = () => (
  <p class="note">
    Règles de la classe : demande l’accord du prof avant de photographier, évite les visages, et ne publie jamais une épreuve en cours.
  </p>
);
