import { useEffect, useState } from 'preact/hooks';
import { activeSubjects, attempt, backend, toast } from '../store';
import { disablePush, enablePush, pushState, readPush } from '../lib/push';
import { Act, Top } from '../ui/bits';

export function Notifications() {
  const [mutes, setMutes] = useState<string[] | null>(null);
  useEffect(() => {
    void readPush();
    backend.mutes().then(setMutes, () => {});
  }, []);
  const state = pushState.value;
  return (
    <main class="page">
      <Top title="Notifications" fallback="#/classe" />
      <p>Tu es prévenu des nouvelles photos, des réponses à tes commentaires, et quand quelqu’un n’arrive pas à lire ta photo.</p>
      <div class="row">
        {state === 'actif' ? <Act class="btn quiet" run={() => attempt(async () => { await disablePush(); toast('Notifications coupées sur cet appareil.'); })}>Couper sur cet appareil</Act>
          : state === 'coupe' ? <Act run={() => attempt(async () => { await enablePush(); toast('Notifications activées.'); })}>Activer sur cet appareil</Act>
            : <p class="warn">{state === 'refuse' ? 'Tu as bloqué les notifications. Réautorise IMG-HUB dans les réglages du téléphone.'
              : 'Notifications impossibles ici. Sur iPhone, il faut iOS 16.4 ou plus et l’appli ajoutée à l’écran d’accueil.'}</p>}
      </div>
      {state === 'actif' && mutes && (
        <section><h2>Matières</h2>
          <fieldset class="checks card">{activeSubjects.value.map((s) => (
            <label key={s.id}><input type="checkbox" checked={!mutes.includes(s.id)} onChange={(e) => {
              const on = e.currentTarget.checked;
              setMutes(on ? mutes.filter((m) => m !== s.id) : [...mutes, s.id]);
              void attempt(() => backend.setMute(s.id, !on)).then((ok) => { if (!ok) setMutes(mutes); });
            }} />{s.name}</label>
          ))}</fieldset></section>
      )}
    </main>
  );
}
