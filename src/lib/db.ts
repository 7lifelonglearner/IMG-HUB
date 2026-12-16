import { openDB, type IDBPDatabase } from 'idb';

/** Stockage du téléphone : photos en préparation, envois en attente, dernière version connue de la classe. */
let opening: Promise<IDBPDatabase> | null = null;
const NAME = 'img-hub';

export function db() {
  opening ??= openDB(NAME, 1, {
    upgrade(d) {
      d.createObjectStore('kv');                              // dernières données connues
      d.createObjectStore('drafts', { keyPath: 'id' });       // photos prises, pas encore publiées
      d.createObjectStore('outbox', { keyPath: 'id' });       // envois en attente (sans les images)
      d.createObjectStore('blobs');                           // images des envois en attente
      d.createObjectStore('shared', { autoIncrement: true }); // reçues par « Partager » depuis WhatsApp
    },
    blocking: (_old, _new, event) => {
      (event.target as IDBDatabase).close();
      opening = null;
    },
    terminated: () => { opening = null; },
  }).catch((e) => {
    opening = null;
    throw e;
  });
  return opening;
}

export const kvGet = async <T>(key: string): Promise<T | undefined> =>
  (await db()).get('kv', key).catch(() => undefined);
export const kvSet = async (key: string, value: unknown) => void (await db()).put('kv', value, key);

/** À la déconnexion : rien ne doit rester pour la personne suivante. */
export async function clearLocal() {
  const d = await db();
  const tx = d.transaction(['kv', 'drafts', 'outbox', 'blobs', 'shared'], 'readwrite');
  await Promise.all([...tx.objectStoreNames].map((s) => tx.objectStore(s).clear()));
  await tx.done;
}
