import { booted, classes, classId, me, online, roomPhotos, sessionLost } from './store';
import { demo } from './config';
import { go, route } from './lib/route';
import { refused, sending, waiting } from './lib/outbox';
import { drafts, preparing } from './drafts';
import { plural } from './lib/text';
import { Icon } from './ui/Icon';
import { Toasts } from './ui/bits';
import { Confirm } from './ui/Sheet';
import { pick } from './ui/capture';
import { update } from './ui/update';
import { Login } from './screens/Login';
import { Join } from './screens/Join';
import { Home } from './screens/Home';
import { SubjectPage } from './screens/Subject';
import { RoomPage } from './screens/Room';
import { Viewer } from './screens/Viewer';
import { Capture } from './screens/Capture';
import { ClassPage } from './screens/Classe';
import { SubjectsPage } from './screens/Subjects';
import { TrashPage } from './screens/Trash';
import { OutboxPage } from './screens/Outbox';
import { Missed } from './screens/Missed';
import { Timetable } from './screens/Timetable';
import { Reports } from './screens/Notes';
import { Notifications } from './screens/Notifications';
import { Favorites } from './screens/Favorites';

export function App() {
  return (
    <>
      <Screen />
      <Toasts />
      <Confirm />
    </>
  );
}

function Screen() {
  const [page = '', id, photo] = route.value;
  if (!booted.value) return null;
  if (!me.value || page === 'connexion') return <Login />;
  if (!classes.value?.length || page === 'rejoindre') return <Join />;

  const inRoom = page === 'salon' ? roomPhotos.value[id] : undefined;
  return (
    <div class="shell" key={classId.value}>
      <Notice />
      {page === 'matiere' ? <SubjectPage id={id} key={id} />
        : page === 'salon' ? <><RoomPage id={id} key={id} />{photo && inRoom?.some((p) => p.id === photo) && <Viewer photos={inRoom} id={photo} base={`#/salon/${id}`} />}</>
          : page === 'photographier' ? <Capture />
            : page === 'classe' ? <ClassPage />
              : page === 'matieres' ? <SubjectsPage />
                : page === 'corbeille' ? <TrashPage />
                  : page === 'envois' ? <OutboxPage />
                    : page === 'rate' ? <Missed />
                    : page === 'emploi' ? <Timetable />
                    : page === 'signalements' ? <Reports />
                    : page === 'notifications' ? <Notifications />
                    : page === 'favoris' ? <Favorites open={id} />
                      : <Home />}
      {page !== 'photographier' && <Tabs page={page} room={page === 'salon' ? id : undefined} />}
    </div>
  );
}

/** Une seule ligne d'état à la fois, la plus importante. */
function Notice() {
  if (sessionLost.value && !demo) {
    return <button type="button" class="notice" onClick={() => go('#/connexion')}><Icon name="key" />Session expirée. Touche pour te reconnecter.</button>;
  }
  if (refused.value.length) return <a class="notice bad" href="#/envois"><Icon name="info" />{plural(refused.value.length, 'envoi refusé', 'envois refusés')}. Touche pour voir.</a>;
  if (waiting.value.length) {
    return <a class="notice" href="#/envois"><Icon name={online.value ? 'upload' : 'offline'} />{sending.value && online.value ? 'Envoi en cours, reste ' : 'En attente de réseau : '}{plural(waiting.value.length, 'élément')}</a>;
  }
  if (!online.value) return <p class="notice"><Icon name="offline" />Hors réseau. Tu vois ce qui est déjà sur ce téléphone.</p>;
  if (update.value) return <button type="button" class="notice" onClick={update.value}><Icon name="restore" />Nouvelle version prête. Touche pour l’installer.</button>;
  return null;
}

function Tabs({ page, room }: { page: string; room?: string }) {
  const n = drafts.value.length + preparing.value;
  return (
    <nav class="tabs" aria-label="Navigation principale">
      <a href="#/" aria-current={page === 'classe' ? undefined : 'page'}><Icon name="book" />Cahiers</a>
      {n > 0
        ? <a class="snap" href="#/photographier"><Icon name="camera" /><span>{plural(n, 'photo')} à publier</span></a>
        : <button type="button" class="snap" onClick={() => pick('camera', room)}><Icon name="camera" /><span>Photographier</span></button>}
      <a href="#/classe" aria-current={page === 'classe' ? 'page' : undefined}><Icon name="people" />Classe</a>
    </nav>
  );
}
