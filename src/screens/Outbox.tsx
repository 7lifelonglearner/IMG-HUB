import { useState } from 'preact/hooks';
import { cancel, lastIssue, outbox, retryIn, sending, type OutItem } from '../lib/outbox';
import { online, roomById, send } from '../store';
import { plural } from '../lib/text';
import { Act, Empty, Top } from '../ui/bits';
import { Icon } from '../ui/Icon';
import { PendingPicture } from '../ui/Picture';
import { ask } from '../ui/Sheet';
import { RoomPicker } from './RoomPicker';

export function OutboxPage() {
  const [moving, setMoving] = useState<string[] | null>(null);
  const list = outbox.value;
  const no = list.filter((i) => i.state === 'refuse');
  const drop = async (i: OutItem) => {
    const name = i.kind === 'room' ? `le salon « ${i.room!.name} »` : 'cette photo';
    if (await ask({ title: `Abandonner ${name} ?`, body: i.kind === 'room' ? 'Il ne sera pas créé.' : 'Elle n’existe que sur ce téléphone et sera perdue.', action: 'Abandonner', danger: true })) await cancel([i.id]);
  };
  return (
    <main class="page">
      <Top title="Envois" fallback="#/" />
      {!list.length ? <Empty title="Tout est envoyé"><p>Les photos publiées sans réseau attendent ici et partent toutes seules.</p></Empty> : (
        <>
          {lastIssue.value && <p class="warn" role="status">{lastIssue.value.message}</p>}
          <div class="row">
            <Act icon="upload" disabled={!online.value || !!sending.value} run={send}>{sending.value ? 'Envoi en cours' : 'Envoyer maintenant'}</Act>
            {no.filter((i) => i.photo).length > 0 && (
              <button type="button" class="btn quiet" onClick={() => setMoving(no.filter((i) => i.photo).map((i) => i.id))}>Choisir un autre salon pour {plural(no.filter((i) => i.photo).length, 'photo refusée', 'photos refusées')}</button>
            )}
          </div>
          <ul class="lines">
            {list.map((i) => (
              <li key={i.id} class="trash-row">
                <span class="line-pic">{i.photo ? <PendingPicture id={i.id} alt="" /> : <Icon name="plus" />}</span>
                <span class="line-text">
                  <strong>{i.kind === 'room' ? `Nouveau salon : ${i.room!.name}` : roomById(i.photo!.roomId)?.name ?? 'Salon introuvable'}</strong>
                  <span class={i.state === 'refuse' ? 'danger-text' : ''}>{i.state === 'refuse' ? i.error : sending.value === i.id ? 'Envoi en cours' : 'En attente'}</span>
                </span>
                <span class="trash-acts">
                  {i.state === 'refuse' && <button type="button" class="text-btn" onClick={() => void retryIn([i.id]).then(send)}>Réessayer</button>}
                  <button type="button" class="text-btn danger-text" disabled={sending.value === i.id} onClick={() => void drop(i)}>Abandonner</button>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {moving && <RoomPicker title="Ranger plutôt dans" onClose={() => setMoving(null)} onPick={(id) => void retryIn(moving, id).then(send)} />}
    </main>
  );
}
