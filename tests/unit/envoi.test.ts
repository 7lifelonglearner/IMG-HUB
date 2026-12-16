import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Backend, PhotoDraft, RoomDraft } from '../../src/backend/types';
import { AppError } from '../../src/lib/errors';
import { clearLocal, db } from '../../src/lib/db';
import { arrived, enqueuePhotos, enqueueRoom, flush, lastIssue, loadOutbox, outbox, pendingBlobs, retryIn, stopOutbox } from '../../src/lib/outbox';

const room: RoomDraft = { id: 'r1', subjectId: 's1', name: 'TD 1', kind: 'td', teacher: null, heldOn: '2026-12-16' };
const photo = (id: string, roomId = 'r1') => ({
  id, roomId, takenOn: '2026-12-16', position: 1, width: 4, height: 3, bytes: 10, full: new ArrayBuffer(8), thumb: new ArrayBuffer(2),
});

/** Serveur imité : garde ce qui est arrivé, et peut tomber en panne à une étape donnée. */
function server() {
  const s = { rooms: [] as string[], files: new Set<string>(), photos: [] as string[], log: [] as string[], fail: (_step: string): Error | null => null };
  const step = (name: string) => {
    s.log.push(name);
    const e = s.fail(name);
    if (e) throw e;
  };
  const backend = {
    async createRoom(_c: string, r: RoomDraft) { step(`room ${r.id}`); if (s.rooms.includes(r.id)) throw new AppError('', 'refus', 'DOUBLON'); s.rooms.push(r.id); },
    async upload(_c: string, id: string, size: string) { step(`${size} ${id}`); s.files.add(`${size} ${id}`); },
    async addPhoto(_c: string, p: PhotoDraft) { step(`row ${p.id}`); if (s.photos.includes(p.id)) throw new AppError('', 'refus', 'DOUBLON'); s.photos.push(p.id); },
    async discardUpload() {},
  } as unknown as Backend;
  return { s, r: { backend, userId: 'u', onSent: vi.fn() } };
}
const network = () => new AppError('Pas de réseau', 'reseau');
beforeEach(async () => { stopOutbox(); await clearLocal(); });

it('un salon créé sans réseau part avant ses photos', async () => {
  const { s, r } = server();
  await enqueueRoom('u', 'c', room);
  await enqueuePhotos('u', 'c', [photo('a'), photo('b')], []);
  await flush(r);
  expect(s.log).toEqual(['room r1', 'thumb a', 'full a', 'row a', 'thumb b', 'full b', 'row b']);
  expect(outbox.value).toEqual([]);
  expect(await pendingBlobs('a')).toBeUndefined();
  expect(r.onSent).toHaveBeenCalledOnce();
});
it('coupure à n’importe quelle étape : rien de perdu, rien en double', async () => {
  for (const cut of ['thumb b', 'full b', 'row b']) {
    stopOutbox();
    await clearLocal();
    const { s, r } = server();
    await enqueuePhotos('u', 'c', [photo('a'), photo('b'), photo('c')], []);
    s.fail = (x) => (x === cut ? network() : null);
    await flush(r);
    expect(outbox.value.map((i) => i.id)).toEqual(['b', 'c']);
    expect(lastIssue.value?.kind).toBe('reseau');
    s.fail = () => null;
    await flush(r);
    expect(s.photos).toEqual(['a', 'b', 'c']);
    expect(outbox.value).toEqual([]);
  }
});
it('réponse perdue après l’enregistrement : le renvoi est reconnu comme déjà arrivé', async () => {
  const { s, r } = server();
  await enqueuePhotos('u', 'c', [photo('a')], []);
  s.photos.push('a'); // le serveur l'a, le téléphone l'ignore
  await flush(r);
  expect(outbox.value).toEqual([]);
  expect(s.photos).toEqual(['a']);
});
it('l’appli fermée puis rouverte retrouve sa file, par utilisateur', async () => {
  await enqueuePhotos('u', 'c', [photo('a')], []);
  await enqueuePhotos('autre', 'c', [photo('z')], []);
  outbox.value = [];
  await loadOutbox('u');
  expect(outbox.value.map((i) => i.id)).toEqual(['a']);
  expect((await pendingBlobs('a'))!.full.byteLength).toBe(8);
});
it('une photo refusée n’arrête pas les suivantes, et peut changer de salon', async () => {
  const { s, r } = server();
  await enqueuePhotos('u', 'c', [photo('a', 'archive'), photo('b')], []);
  s.fail = (x) => (x === 'row a' ? new AppError('Salon archivé', 'refus', 'DROIT') : null);
  await flush(r);
  expect(s.photos).toEqual(['b']);
  expect(outbox.value).toMatchObject([{ id: 'a', state: 'refuse', error: 'Salon archivé' }]);
  s.fail = () => null;
  await retryIn(['a'], 'r1');
  expect(outbox.value[0].photo!.roomId).toBe('r1');
  await flush(r);
  expect(s.photos).toEqual(['b', 'a']);
});
it('salon refusé : ses photos restent sur le téléphone', async () => {
  const { s, r } = server();
  await enqueueRoom('u', 'c', room);
  await enqueuePhotos('u', 'c', [photo('a')], []);
  s.fail = (x) => (x.startsWith('room') ? new AppError('Non', 'refus') : null);
  await flush(r);
  expect(outbox.value.map((i) => i.state)).toEqual(['refuse', 'refuse']);
  expect(await pendingBlobs('a')).toBeDefined();
});
it('attend qu’un nouveau salon existe avant d’y déplacer des photos', async () => {
  const { s, r } = server();
  await enqueueRoom('u', 'c', room);
  const ok = arrived('r1').then(() => s.rooms.slice());
  await flush(r);
  expect(await ok).toEqual(['r1']);
  await arrived('r1'); // déjà là : immédiat
  await enqueueRoom('u', 'c', { ...room, id: 'r2' });
  s.fail = () => network();
  const ko = arrived('r2');
  void flush(r);
  await expect(ko).rejects.toThrow('pas encore créé');
});
it('session expirée : la file attend la reconnexion', async () => {
  const { s, r } = server();
  await enqueuePhotos('u', 'c', [photo('a')], []);
  s.fail = () => new AppError('Session', 'session');
  await flush(r);
  expect(outbox.value).toMatchObject([{ state: 'attente' }]);
  expect(lastIssue.value?.kind).toBe('session');
});
it('deux envois lancés ensemble ne doublent rien', async () => {
  const { s, r } = server();
  await enqueuePhotos('u', 'c', [photo('a'), photo('b')], []);
  await Promise.all([flush(r), flush(r), flush(r)]);
  await vi.waitFor(() => expect(outbox.value).toEqual([]));
  expect(s.photos).toEqual(['a', 'b']);
});
it('publier retire les brouillons dans la même opération', async () => {
  await (await db()).put('drafts', { id: 'a' });
  await enqueuePhotos('u', 'c', [photo('a')], ['a']);
  expect(await (await db()).getAll('drafts')).toEqual([]);
});
