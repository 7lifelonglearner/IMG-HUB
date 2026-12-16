import { openDB } from 'idb';
import { AppError } from '../lib/errors';
import { isoDay } from '../lib/dates';
import { boards, type Board } from '../demo/boards';
import type {
  Backend, ClassData, Note, NoteDraft, Slot, Kind, Me, Member, MyClass, Photo, PhotoDraft, Role, Room, RoomDraft, Size, Subject,
} from './types';

/** Mode essai : une fausse classe qui vit uniquement sur cet appareil. */
type StoredRoom = Omit<Room, 'count' | 'lastPhotoAt' | 'coverId'>;
interface State {
  me: Me | null;
  classes: MyClass[];
  members: Member[];
  subjects: Subject[];
  rooms: StoredRoom[];
  photos: (Photo & { board?: number })[];
  favorites: string[];
  slots: Slot[];
  notes: Note[];
  seenAt: string;
}

const uid = () => crypto.randomUUID();
const ME = 'essai-moi';
const dayAgo = (n: number) => isoDay(Date.now() - n * 864e5);

function seed(): State {
  const names: [string, string | null][] = [
    ['Mécanique des sols', null], ['Théorie des poutres', null], ['Topographie', null],
    ['Analyse', null], ['Lois de comportement', null], ['Anglais', null],
  ];
  const subjects = names.map(([name, teacher], i): Subject =>
    ({ id: uid(), name, teacher, color: i, position: i, archived: false }));
  const members: Member[] = [
    { id: ME, name: 'Toi', pseudo: 'toi', role: 'delegue', status: 'actif' },
    { id: 'essai-a', name: 'Awa', pseudo: 'awa.essai', role: 'membre', status: 'actif' },
    { id: 'essai-b', name: 'Moussa', pseudo: 'moussa.essai', role: 'membre', status: 'actif' },
  ];
  const rooms: StoredRoom[] = [];
  const photos: State['photos'] = [];
  const room = (s: number, name: string, kind: Kind, days: number, author: string) => {
    const r = { id: uid(), subjectId: subjects[s].id, name, kind, teacher: null, heldOn: dayAgo(days), createdBy: author, createdAt: new Date(Date.now() - days * 864e5).toISOString(), archived: false };
    rooms.push(r);
    return (list: number[], daysAgo: number, by: string) => list.forEach((board, i) => {
      const at = Date.now() - daysAgo * 864e5 + i * 6e4;
      photos.push({ id: uid(), roomId: r.id, takenOn: isoDay(at), position: at, width: boards[board].w, height: boards[board].h, bytes: 290_000, authorId: by, createdAt: new Date(at).toISOString(), deletedAt: null, deletedBy: null, board });
    });
  };
  const at = (id: string) => boards.findIndex((b: Board) => b.id === id);
  const cours = room(0, 'Contraintes dans les sols', 'cours', 9, 'essai-a');
  cours([at('sols-1'), at('sols-2')], 9, 'essai-a');
  cours([at('sols-3')], 2, 'essai-b');
  room(1, 'TD 2, poutre sur deux appuis', 'correction', 1, 'essai-b')([at('poutre-1'), at('poutre-2')], 1, 'essai-b');
  room(2, 'Nivellement direct', 'tp', 4, 'essai-a')([at('topo-1')], 4, 'essai-a');
  room(3, 'Développements limités', 'cours', 6, 'essai-b')([at('analyse-1')], 6, 'essai-b');
  return {
    me: null, members, subjects, rooms, photos, favorites: [],
    seenAt: new Date(Date.now() - 3 * 864e5).toISOString(),
    slots: [[0, 1, '08:00', '10:00'], [1, 1, '10:15', '12:15'], [2, 2, '08:00', '12:00'], [3, 3, '08:00', '10:00'], [4, 4, '10:15', '12:15'], [5, 5, '15:00', '17:00']]
      .map(([s, weekday, starts, ends]): Slot => ({ id: uid(), subjectId: subjects[s as number].id, weekday: weekday as number, starts: starts as string, ends: ends as string })),
    notes: [
      { id: uid(), kind: 'commentaire', photoId: photos[0].id, roomId: null, body: 'Attention, la nappe est à 3 m, pas à 5 m.', authorId: 'essai-b', createdAt: new Date(Date.now() - 8 * 864e5).toISOString(), resolved: false },
      { id: uid(), kind: 'manque', photoId: null, roomId: rooms[0].id, body: 'quelqu’un a la définition du poids volumique déjaugé ?', authorId: 'essai-b', createdAt: new Date(Date.now() - 864e5).toISOString(), resolved: false },
    ],
    classes: [{ id: 'essai-classe', name: 'L3 Génie civil (essai)', school: 'UFR SI, Thiès', code: 'ESSA2345', role: 'delegue' }],
  };
}

export class DemoBackend implements Backend {
  private d = openDB('img-hub-essai', 1, {
    upgrade(x) {
      x.createObjectStore('state');
      x.createObjectStore('files');
    },
  });
  private s!: State;
  private ready = this.load();

  private async load() {
    const old = await (await this.d).get('state', 'v1');
    // Essai commencé avec la V1 : on complète avec les nouveautés
    this.s = old ? { slots: [], notes: [], seenAt: new Date().toISOString(), ...old } : seed();
  }
  private async save() {
    await (await this.d).put('state', this.s, 'v1');
  }
  private async act<T>(job: () => T): Promise<T> {
    await this.ready;
    const r = job();
    await this.save();
    return structuredClone(r);
  }
  private late = () => new AppError('Le mode essai ne contient qu’une classe. Branche Supabase pour inviter les autres.');

  currentUser() { return this.act(() => this.s.me); }
  onSignedOut() {}
  signUp(_p: string, _w: string, name: string) { return this.signIn('', '', name); }
  signIn(_p: string, _w: string, name = 'Toi') {
    return this.act(() => {
      this.s.members[0].name = name;
      return (this.s.me = { id: ME, name, pseudo: 'toi' });
    });
  }
  async signInGoogle() {}
  async signOut() { await this.act(() => (this.s.me = null)); }
  async useResetCode() { return false; }
  async changePassword() {}
  async renameMe(name: string) {
    await this.act(() => { this.s.me!.name = this.s.members[0].name = name.trim(); });
  }

  myClasses() { return this.act(() => this.s.classes); }
  classPreview(code: string) {
    return this.act(() => (code.toUpperCase() === this.s.classes[0].code ? this.s.classes[0].name : null));
  }
  async createClass(): Promise<string> { throw this.late(); }
  async joinClass(code: string) {
    await this.ready;
    if (code.toUpperCase().replace(/[^A-Z0-9]/g, '') !== this.s.classes[0].code) throw this.late();
    return this.s.classes[0].id;
  }
  async leaveClass() { throw new AppError('La classe doit garder au moins un délégué. Nommes-en un autre d’abord.'); }
  async renameClass(_c: string, name: string, school: string) {
    await this.act(() => Object.assign(this.s.classes[0], { name: name.trim(), school: school.trim() || null }));
  }
  renewCode() {
    return this.act(() => (this.s.classes[0].code = Array.from({ length: 8 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 31)]).join('')));
  }
  async setRole(_c: string, userId: string, role: Role) {
    await this.act(() => {
      if (role === 'membre' && !this.s.members.some((m) => m.id !== userId && m.role === 'delegue' && m.status === 'actif')) {
        throw new AppError('La classe doit garder au moins un délégué. Nommes-en un autre d’abord.');
      }
      this.s.members.find((m) => m.id === userId)!.role = role;
      if (userId === ME) this.s.classes[0].role = role;
    });
  }
  async setExcluded(_c: string, userId: string, excluded: boolean) {
    await this.act(() => Object.assign(this.s.members.find((m) => m.id === userId)!, { status: excluded ? 'exclu' : 'actif', role: 'membre' }));
  }
  async createResetCode() { return 'ESSA7777'; }

  classData(): Promise<ClassData> {
    return this.act(() => ({
      members: this.s.members,
      subjects: [...this.s.subjects].sort((a, b) => a.position - b.position),
      favorites: this.s.favorites,
      slots: [...this.s.slots].sort((a, b) => a.weekday - b.weekday || a.starts.localeCompare(b.starts)),
      news: { seenAt: this.s.seenAt, count: this.s.photos.filter((p) => !p.deletedAt && p.authorId !== ME && p.createdAt > this.s.seenAt).length },
      reports: this.s.notes.filter((n) => n.kind === 'signalement' && !n.resolved).length,
      pushKey: null,
      rooms: this.s.rooms.map((r): Room => {
        const p = this.s.photos.filter((x) => x.roomId === r.id && !x.deletedAt);
        const cover = [...p].sort((a, b) => b.takenOn.localeCompare(a.takenOn) || b.position - a.position)[0];
        return { ...r, count: p.length, coverId: cover?.id ?? null, lastPhotoAt: p.map((x) => x.createdAt).sort().at(-1) ?? null };
      }).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    }));
  }
  classBytes() { return this.act(() => this.s.photos.reduce((n, p) => n + p.bytes, 0)); }
  async saveSubject(_c: string, s: Subject) {
    await this.act(() => {
      const i = this.s.subjects.findIndex((x) => x.id === s.id);
      if (i < 0) this.s.subjects.push(s);
      else this.s.subjects[i] = s;
    });
  }
  async deleteSubject(id: string) {
    await this.act(() => {
      if (this.s.rooms.some((r) => r.subjectId === id)) throw new AppError('Impossible : cet élément est encore utilisé.', 'refus', 'UTILISE');
      this.s.subjects = this.s.subjects.filter((s) => s.id !== id);
    });
  }
  async createRoom(_c: string, r: RoomDraft) {
    await this.act(() => {
      if (!this.s.rooms.some((x) => x.id === r.id)) {
        this.s.rooms.push({ ...r, createdBy: ME, createdAt: new Date().toISOString(), archived: false });
      }
    });
  }
  async updateRoom(r: RoomDraft) {
    await this.act(() => Object.assign(this.s.rooms.find((x) => x.id === r.id)!, r));
  }
  async archiveRoom(id: string, archived: boolean) {
    await this.act(() => { this.s.rooms.find((x) => x.id === id)!.archived = archived; });
  }
  async deleteRoom(id: string) {
    await this.act(() => {
      if (this.s.photos.some((p) => p.roomId === id)) throw new AppError('Impossible : cet élément est encore utilisé.', 'refus', 'UTILISE');
      this.s.rooms = this.s.rooms.filter((r) => r.id !== id);
    });
  }

  photos(roomId: string): Promise<Photo[]> {
    return this.act(() => this.s.photos.filter((p) => p.roomId === roomId && !p.deletedAt)
      .sort((a, b) => a.takenOn.localeCompare(b.takenOn) || a.position - b.position));
  }
  photosByIds(_c: string, ids: string[]): Promise<Photo[]> {
    return this.act(() => this.s.photos.filter((p) => ids.includes(p.id) && !p.deletedAt));
  }
  trash(): Promise<Photo[]> {
    return this.act(() => this.s.photos.filter((p) => p.deletedAt).sort((a, b) => b.deletedAt!.localeCompare(a.deletedAt!)));
  }
  async upload(_c: string, id: string, size: Size, blob: Blob) {
    await (await this.d).put('files', await blob.arrayBuffer(), `${size}/${id}`);
  }
  async download(_c: string, id: string, size: Size) {
    await this.ready;
    const buf = await (await this.d).get('files', `${size}/${id}`);
    if (buf) return new Blob([buf], { type: (size === 'full' && this.s.photos.find((x) => x.id === id)?.mime) || 'image/jpeg' });
    const p = this.s.photos.find((x) => x.id === id);
    if (p?.board === undefined) throw new AppError('Cette photo n’existe plus.', 'refus', 'ABSENT');
    return (await fetch(boards[p.board].src)).blob();
  }
  async videoUrl(c: string, p: Photo) {
    return URL.createObjectURL(await this.download(c, p.id, 'full'));
  }
  async addPhoto(_c: string, p: PhotoDraft) {
    await this.act(() => {
      if (!this.s.photos.some((x) => x.id === p.id)) {
        this.s.photos.push({ ...p, authorId: ME, createdAt: new Date().toISOString(), deletedAt: null, deletedBy: null });
      }
    });
  }
  async arrange(ids: string[], change: object) {
    await this.act(() => this.s.photos.filter((p) => ids.includes(p.id)).forEach((p) => Object.assign(p, change)));
  }
  trashPhotos(ids: string[]) {
    return this.act(() => {
      const l = this.s.photos.filter((p) => ids.includes(p.id));
      l.forEach((p) => Object.assign(p, { deletedAt: new Date().toISOString(), deletedBy: ME }));
      return l.length;
    });
  }
  restorePhotos(ids: string[]) {
    return this.act(() => {
      const l = this.s.photos.filter((p) => ids.includes(p.id));
      l.forEach((p) => Object.assign(p, { deletedAt: null, deletedBy: null }));
      return l.length;
    });
  }
  async purge(_c: string, ids: string[]) {
    const d = await this.d;
    for (const id of ids) await Promise.all([d.delete('files', `full/${id}`), d.delete('files', `thumb/${id}`)]);
    await this.act(() => { this.s.photos = this.s.photos.filter((p) => !ids.includes(p.id)); });
  }
  async discardUpload() {}
  async setFavorite(id: string, on: boolean) {
    await this.act(() => { this.s.favorites = on ? [...new Set([...this.s.favorites, id])] : this.s.favorites.filter((f) => f !== id); });
  }

  async addSlot(_c: string, s: Slot) { await this.act(() => { this.s.slots.push(s); }); }
  async deleteSlot(id: string) { await this.act(() => { this.s.slots = this.s.slots.filter((s) => s.id !== id); }); }
  photosSince(_c: string, since: { publishedAfter: string } | { takenFrom: string }): Promise<Photo[]> {
    return this.act(() => this.s.photos.filter((p) => !p.deletedAt && ('publishedAfter' in since ? p.authorId !== ME && p.createdAt > since.publishedAfter : p.takenOn >= since.takenFrom))
      .sort((a, b) => a.takenOn.localeCompare(b.takenOn) || a.position - b.position));
  }
  async markSeen(_c: string, at: string) { await this.act(() => { if (at > this.s.seenAt) this.s.seenAt = at; }); }
  roomNotes(_c: string, roomId: string): Promise<Note[]> {
    return this.act(() => this.s.notes.filter((n) => n.roomId === roomId || this.s.photos.some((p) => p.id === n.photoId && p.roomId === roomId && !p.deletedAt)));
  }
  openReports() {
    return this.act(() => this.s.notes.filter((n) => n.kind === 'signalement' && !n.resolved)
      .flatMap((n) => { const p = this.s.photos.find((x) => x.id === n.photoId && !x.deletedAt); return p ? [{ ...n, roomId: p.roomId }] : []; }));
  }
  async addNote(_c: string, n: NoteDraft) {
    await this.act(() => { this.s.notes.push({ ...n, body: n.body.trim(), authorId: ME, createdAt: new Date().toISOString(), resolved: false }); });
  }
  async resolveNote(id: string, resolved: boolean) { await this.act(() => { this.s.notes.find((n) => n.id === id)!.resolved = resolved; }); }
  async deleteNote(id: string) { await this.act(() => { this.s.notes = this.s.notes.filter((n) => n.id !== id); }); }
  async pushKey() { return null; }
  async wakePush() { throw new AppError('Les notifications n’existent pas en mode essai.'); }
  async savePush() {}
  async dropPush() {}
  async mutes() { return []; }
  async setMute() {}
}
