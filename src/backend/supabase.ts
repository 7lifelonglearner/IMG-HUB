import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { config, appUrl } from '../config';
import { AppError, OFFLINE, fromCode } from '../lib/errors';
import { pseudoOf } from '../lib/text';
import type {
  Backend, ClassData, Note, NoteDraft, PushTarget, Slot, Me, Member, MyClass, Photo, PhotoDraft, Role, Room, RoomDraft, Size, Subject, VideoMime,
} from './types';

// Les comptes à pseudo ont une adresse fictive : .invalid est réservé et n'existe jamais.
const mail = (pseudo: string) => `${pseudoOf(pseudo)}@img-hub.invalid`;
const ext = (mime?: string | null) => (mime === 'video/mp4' ? '.mp4' : mime === 'video/webm' ? '.webm' : '.jpg');
/** <classe>/<id>.jpg (ou .mp4, .webm pour une vidéo) et sa miniature <classe>/<id>.min.jpg. */
const path = (classId: string, id: string, size: Size, mime?: string | null) => `${classId}/${id}${size === 'thumb' ? '.min.jpg' : ext(mime)}`;
/** Tous les fichiers possibles d'un élément : effacer un fichier absent n'est pas une erreur. */
const allPaths = (classId: string, id: string) => ['.jpg', '.min.jpg', '.mp4', '.webm'].map((e) => `${classId}/${id}${e}`);

interface RawError { message?: string; code?: string; status?: number | string; statusCode?: string; name?: string }

const NETWORK = /failed to fetch|load failed|networkerror|network request failed|fetch failed|aborted|timeout|err_/i;

export function translate(raw: unknown, httpStatus?: number): AppError {
  const e = (raw ?? {}) as RawError;
  const msg = e.message ?? '';
  const status = Number(e.status ?? httpStatus ?? e.statusCode ?? 0);
  const known = fromCode(msg);
  if (known) return known;
  if (e.name === 'AuthRetryableFetchError' || (NETWORK.test(msg) && !status)) return new AppError(OFFLINE, 'reseau');
  switch (e.code) {
    case 'invalid_credentials': return new AppError('Pseudo ou mot de passe incorrect.');
    case 'user_already_exists':
    case 'email_exists': return new AppError('Ce pseudo est déjà pris. Choisis-en un autre.');
    case 'weak_password': return new AppError('Mot de passe trop faible : 8 caractères au minimum.');
    case 'same_password': return new AppError('C’est déjà ton mot de passe actuel.');
    case 'signup_disabled': return new AppError('Les inscriptions sont fermées. Vois avec ton délégué.');
    // « Confirm email » actif : Supabase essaie d'écrire à l'adresse factice du pseudo,
    // ce qui échoue (adresse refusée, ou limite de 2 e-mails par heure atteinte).
    case 'email_not_confirmed':
    case 'over_email_send_rate_limit':
    case 'email_address_invalid':
      return new AppError('Réglage Supabase à corriger : désactive « Confirm email » (voir MISE-EN-LIGNE.md).');
    case 'PGRST202': case 'PGRST204': case 'PGRST205': case '42P01': case '42703':
      return new AppError('La base n’est pas à jour : un délégué doit coller le fichier _v2.sql dans Supabase (voir MISE-EN-LIGNE.md).');
    case '23505': return new AppError('Cet élément existe déjà.', 'refus', 'DOUBLON');
    case '23503': return new AppError('Impossible : cet élément est encore utilisé.', 'refus', 'UTILISE');
    case '23514': return new AppError('Un champ est vide ou trop long.');
    case '42501': return new AppError('Tu n’as pas le droit de faire ça, ou ce salon est archivé.', 'refus', 'DROIT');
  }
  if (status === 404 || e.statusCode === '404' || /object not found/i.test(msg)) {
    return new AppError('Cette photo n’existe plus.', 'refus', 'ABSENT');
  }
  if (status === 409 || e.statusCode === '409') return new AppError('Ce fichier existe déjà.', 'refus', 'DOUBLON');
  if (status === 402) {
    return new AppError('Le quota gratuit de Supabase est dépassé. Préviens un délégué.', 'reseau');
  }
  if (status === 429) {
    return new AppError('Trop de demandes depuis ce réseau. Attends 5 minutes ou passe en données mobiles.', 'reseau');
  }
  if (status === 401 || /jwt|session.*missing/i.test(msg)) {
    return new AppError('Ta session a expiré. Reconnecte-toi.', 'session');
  }
  if (/row-level security/i.test(msg)) return new AppError('Tu n’as pas le droit de faire ça.', 'refus', 'DROIT');
  if (status === 413 || /exceeded the maximum/i.test(msg)) return new AppError('Fichier trop lourd pour le serveur.');
  if (/mime type .* is not supported/i.test(msg)) {
    return new AppError('La base n’accepte pas encore les vidéos : un délégué doit appliquer le fichier _v3_videos.sql (voir MISE-EN-LIGNE.md).');
  }
  if (status >= 500 || status === 408) {
    return new AppError('Le serveur ne répond pas pour l’instant. Nouvel essai bientôt.', 'reseau');
  }
  if (!status) return new AppError(OFFLINE, 'reseau');
  return new AppError(`Le serveur a refusé (${msg || status}).`);
}

type Result<T> = { data: T; error: unknown; status?: number };
async function ok<T = any>(query: PromiseLike<{ data: unknown; error: unknown; status?: number }>): Promise<T> {
  let r: Result<T>;
  try {
    r = (await query) as Result<T>;
  } catch (e) {
    throw translate(e);
  }
  if (r.error) throw translate(r.error, r.status);
  return r.data;
}

const toPhoto = (r: Record<string, any>): Photo => ({
  id: r.id, roomId: r.room_id, authorId: r.author_id, takenOn: r.taken_on, position: r.position,
  width: r.width, height: r.height, bytes: r.bytes, createdAt: r.created_at,
  deletedAt: r.deleted_at, deletedBy: r.deleted_by,
  media: r.media ?? 'photo', mime: r.mime ?? null, duration: r.duration ?? null,
});
const toNote = (n: Record<string, any>): Note => ({
  id: n.id, kind: n.kind, photoId: n.photo_id, roomId: n.room_id, body: n.body, authorId: n.author_id,
  createdAt: n.created_at, resolved: !!n.resolved_at,
});
const roomRow = (r: RoomDraft) => ({
  subject_id: r.subjectId, name: r.name.trim(), kind: r.kind, teacher: r.teacher?.trim() || null, held_on: r.heldOn,
});

export class SupabaseBackend implements Backend {
  private sb: SupabaseClient;

  constructor() {
    this.sb = createClient(config.url, config.key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', storageKey: 'img-hub-session' },
    });
  }

  /** L'API renvoie au plus 1000 lignes : on tourne les pages. */
  private async all<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
    const out: T[] = [];
    for (;;) {
      const rows = (await ok<T[] | null>(page(out.length, out.length + 999))) ?? [];
      out.push(...rows);
      if (rows.length < 1000) return out;
    }
  }

  private async profile(id: string): Promise<Me> {
    return ok(this.sb.from('profiles').select('id, name, pseudo').eq('id', id).single()) as Promise<Me>;
  }

  async currentUser() {
    const { data, error } = await this.sb.auth.getSession();
    if (error) throw translate(error);
    return data.session ? this.profile(data.session.user.id) : null;
  }
  onSignedOut(cb: () => void) {
    this.sb.auth.onAuthStateChange((event) => event === 'SIGNED_OUT' && cb());
  }
  async signUp(pseudo: string, password: string, name: string) {
    const { user, session } = await ok(this.sb.auth.signUp({ email: mail(pseudo), password, options: { data: { name: name.trim() } } }));
    if (!session || !user) throw translate({ code: 'email_not_confirmed' });
    return this.profile(user.id);
  }
  async signIn(pseudo: string, password: string) {
    // Un compte créé avec une vraie adresse reste utilisable
    const email = pseudo.includes('@') ? pseudo.trim() : mail(pseudo);
    const { user } = await ok(this.sb.auth.signInWithPassword({ email, password })) as { user: { id: string } };
    return this.profile(user.id);
  }
  async signInGoogle() {
    await ok(this.sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: appUrl() } }));
  }
  async signOut() {
    // « local » : marche aussi sans réseau, et ne déconnecte pas les autres appareils
    await this.sb.auth.signOut({ scope: 'local' }).catch(() => {});
  }
  useResetCode(pseudo: string, code: string, password: string) {
    return ok(this.sb.rpc('use_reset_code', { p_pseudo: pseudoOf(pseudo), p_code: code, p_password: password })) as Promise<boolean>;
  }
  async changePassword(password: string) {
    await ok(this.sb.auth.updateUser({ password }));
  }
  async renameMe(name: string) {
    const { data } = await this.sb.auth.getSession();
    await ok(this.sb.from('profiles').update({ name: name.trim() }).eq('id', data.session!.user.id));
  }

  async myClasses(): Promise<MyClass[]> {
    const { data } = await this.sb.auth.getSession();
    const id = data.session?.user.id;
    if (!id) throw new AppError('Ta session a expiré. Reconnecte-toi.', 'session');
    const rows = await ok(this.sb.from('memberships').select('role, joined_at, classes(id, name, school, code)')
      .eq('user_id', id).eq('status', 'actif').order('joined_at')) as any[];
    return rows.map((r) => ({ ...r.classes, role: r.role }));
  }
  classPreview(code: string) {
    return ok(this.sb.rpc('class_preview', { p_code: code })) as Promise<string | null>;
  }
  async createClass(name: string, school: string, subjects: string[]) {
    const id = await ok(this.sb.rpc('create_class', { p_name: name, p_school: school })) as string;
    if (subjects.length) {
      await ok(this.sb.from('subjects').insert(
        subjects.map((s, i) => ({ class_id: id, name: s, color: i % 10, position: i })),
      ));
    }
    return id;
  }
  joinClass(code: string) {
    return ok(this.sb.rpc('join_class', { p_code: code })) as Promise<string>;
  }
  async leaveClass(classId: string) {
    await ok(this.sb.rpc('leave_class', { p_class: classId }));
  }
  async renameClass(classId: string, name: string, school: string) {
    await ok(this.sb.from('classes').update({ name: name.trim(), school: school.trim() || null }).eq('id', classId));
  }
  renewCode(classId: string) {
    return ok(this.sb.rpc('renew_code', { p_class: classId })) as Promise<string>;
  }
  async setRole(classId: string, userId: string, role: Role) {
    await ok(this.sb.rpc('set_role', { p_class: classId, p_user: userId, p_role: role }));
  }
  async setExcluded(classId: string, userId: string, excluded: boolean) {
    await ok(this.sb.rpc('exclude_member', { p_class: classId, p_user: userId, p_excluded: excluded }));
  }
  createResetCode(classId: string, userId: string) {
    return ok(this.sb.rpc('create_reset_code', { p_class: classId, p_user: userId })) as Promise<string>;
  }

  async classData(classId: string): Promise<ClassData> {
    const [members, subjects, rooms, stats, favorites, slots, news, reports, pushKey] = await Promise.all([
      this.all<any>((a, b) => this.sb.from('memberships')
        .select('role, status, profiles(id, name, pseudo)').eq('class_id', classId).order('user_id').range(a, b)),
      this.all<any>((a, b) => this.sb.from('subjects')
        .select('id, name, teacher, color, position, archived_at').eq('class_id', classId).order('position').order('id').range(a, b)),
      this.all<any>((a, b) => this.sb.from('rooms')
        .select('*').eq('class_id', classId).order('created_at', { ascending: false }).order('id').range(a, b)),
      this.all<any>((a, b) => this.sb.rpc('room_stats', { p_class: classId }).order('room_id').range(a, b)),
      this.all<any>((a, b) => this.sb.from('favorites')
        .select('photo_id, photos!inner(class_id)').eq('photos.class_id', classId).order('photo_id').range(a, b)),
      this.all<any>((a, b) => this.sb.from('slots').select('*').eq('class_id', classId)
        .order('weekday').order('starts').order('id').range(a, b)),
      ok<any[]>(this.sb.rpc('class_news', { p_class: classId })),
      ok<any[]>(this.sb.from('notes').select('id').eq('class_id', classId).eq('kind', 'signalement').is('resolved_at', null).limit(100)),
      this.pushKey(),
    ]);
    const byRoom = new Map(stats.map((s) => [s.room_id, s]));
    return {
      members: members.map((m): Member => ({ ...m.profiles, role: m.role, status: m.status })),
      subjects: subjects.map((s): Subject => ({
        id: s.id, name: s.name, teacher: s.teacher, color: s.color, position: s.position, archived: !!s.archived_at,
      })),
      rooms: rooms.map((r): Room => ({
        id: r.id, subjectId: r.subject_id, name: r.name, kind: r.kind, teacher: r.teacher, heldOn: r.held_on,
        createdBy: r.created_by, createdAt: r.created_at, archived: !!r.archived_at,
        count: byRoom.get(r.id)?.photo_count ?? 0,
        lastPhotoAt: byRoom.get(r.id)?.last_photo_at ?? null,
        coverId: byRoom.get(r.id)?.cover_id ?? null,
      })),
      favorites: favorites.map((f) => f.photo_id),
      slots: slots.map((s): Slot => ({ id: s.id, subjectId: s.subject_id, weekday: s.weekday, starts: s.starts.slice(0, 5), ends: s.ends.slice(0, 5) })),
      news: { seenAt: news[0]?.seen_at ?? '', count: news[0]?.photo_count ?? 0 },
      reports: reports.length,
      pushKey,
    };
  }
  classBytes(classId: string) {
    return ok(this.sb.rpc('class_bytes', { p_class: classId })) as Promise<number>;
  }
  async saveSubject(classId: string, s: Subject, isNew: boolean) {
    const row = { name: s.name.trim(), teacher: s.teacher?.trim() || null, color: s.color, position: s.position };
    await ok(isNew
      ? this.sb.from('subjects').insert({ ...row, id: s.id, class_id: classId })
      : this.sb.from('subjects').update({ ...row, archived_at: s.archived ? new Date().toISOString() : null }).eq('id', s.id));
  }
  async deleteSubject(id: string) {
    await ok(this.sb.from('subjects').delete().eq('id', id));
  }
  async createRoom(classId: string, r: RoomDraft) {
    await ok(this.sb.from('rooms').insert({ ...roomRow(r), id: r.id, class_id: classId }));
  }
  async updateRoom(r: RoomDraft) {
    const rows = await ok(this.sb.from('rooms').update(roomRow(r)).eq('id', r.id).select('id')) as unknown[];
    if (!rows.length) throw translate({ code: '42501' });
  }
  async archiveRoom(id: string, archived: boolean) {
    await ok(this.sb.rpc('archive_room', { p_room: id, p_archived: archived }));
  }
  async deleteRoom(id: string) {
    const rows = await ok(this.sb.from('rooms').delete().eq('id', id).select('id')) as unknown[];
    if (!rows.length) throw translate({ code: '42501' });
  }

  async photos(roomId: string) {
    const rows = await this.all<any>((a, b) => this.sb.from('photos').select('*').eq('room_id', roomId)
      .is('deleted_at', null).order('taken_on').order('position').order('id').range(a, b));
    return rows.map(toPhoto);
  }
  async photosByIds(classId: string, ids: string[]) {
    const out: Photo[] = [];
    for (let i = 0; i < ids.length; i += 100) {
      const rows = await ok(this.sb.from('photos').select('*').eq('class_id', classId)
        .in('id', ids.slice(i, i + 100)).is('deleted_at', null)) as any[];
      out.push(...rows.map(toPhoto));
    }
    return out;
  }
  async trash(classId: string) {
    const rows = await this.all<any>((a, b) => this.sb.from('photos').select('*').eq('class_id', classId)
      .not('deleted_at', 'is', null).order('deleted_at', { ascending: false }).order('id').range(a, b));
    return rows.map(toPhoto);
  }
  async upload(classId: string, id: string, size: Size, blob: Blob) {
    const type = size === 'full' && blob.type.startsWith('video/') ? blob.type : 'image/jpeg';
    const { error } = await this.sb.storage.from('photos')
      .upload(path(classId, id, size, type), blob, { contentType: type, cacheControl: '31536000' })
      .catch((e) => ({ error: e }));
    if (error) {
      const t = translate(error);
      if (t.code !== 'DOUBLON') throw t; // déjà arrivé lors d'un essai précédent
    }
  }
  async download(classId: string, id: string, size: Size) {
    try {
      return await ok<Blob>(this.sb.storage.from('photos').download(path(classId, id, size)));
    } catch (e) {
      if (!(e instanceof AppError) || e.code !== 'ABSENT' || size === 'thumb' || !config.drive) throw e;
      return this.fromDrive(id);
    }
  }
  async videoUrl(classId: string, p: Photo) {
    try {
      const r = await ok<{ signedUrl: string }>(this.sb.storage.from('photos').createSignedUrl(path(classId, p.id, 'full', p.mime), 3600));
      return r.signedUrl;
    } catch (e) {
      if (!(e instanceof AppError) || e.code !== 'ABSENT' || !config.drive) throw e;
      return URL.createObjectURL(await this.fromDrive(p.id, p.mime ?? 'video/mp4'));
    }
  }
  /** Photo ou vidéo ancienne : l'original n'est plus que dans le Drive (voir drive/Code.gs). */
  private async fromDrive(id: string, type: VideoMime | 'image/jpeg' = 'image/jpeg'): Promise<Blob> {
    const { data } = await this.sb.auth.getSession();
    let answer: { ok: boolean; image?: string; type?: string };
    try {
      // text/plain : Google Apps Script ne répond pas aux requêtes de contrôle CORS
      const r = await fetch(config.drive, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ photo: id, jeton: data.session?.access_token }),
      });
      answer = await r.json();
    } catch {
      throw new AppError(OFFLINE, 'reseau');
    }
    if (!answer.ok || !answer.image) throw new AppError('Photo introuvable dans le Drive de la classe.', 'refus', 'ABSENT');
    const bytes = Uint8Array.from(atob(answer.image), (c) => c.charCodeAt(0));
    return new Blob([bytes], { type: answer.type ?? type });
  }
  async addPhoto(classId: string, p: PhotoDraft) {
    await ok(this.sb.from('photos').insert({
      id: p.id, class_id: classId, room_id: p.roomId, taken_on: p.takenOn, position: p.position,
      width: p.width, height: p.height, bytes: p.bytes,
      // Colonnes ajoutées par la v3 : une photo s'en passe, pour marcher aussi sur une base pas encore à jour
      ...(p.media === 'video' && { media: 'video', mime: p.mime, duration: p.duration }),
    }));
  }
  async arrange(ids: string[], change: { roomId?: string; takenOn?: string; position?: number }) {
    const row = {
      ...(change.roomId && { room_id: change.roomId }),
      ...(change.takenOn && { taken_on: change.takenOn }),
      ...(change.position !== undefined && { position: change.position }),
    };
    const rows = await ok(this.sb.from('photos').update(row).in('id', ids).select('id')) as unknown[];
    if (rows.length < ids.length) {
      throw new AppError(rows.length
        ? `${rows.length} sur ${ids.length} modifiées : les autres ne sont pas à toi.`
        : 'Tu ne peux modifier que tes propres photos.');
    }
  }
  trashPhotos(ids: string[]) {
    return ok(this.sb.rpc('trash_photos', { p_ids: ids })) as Promise<number>;
  }
  restorePhotos(ids: string[]) {
    return ok(this.sb.rpc('restore_photos', { p_ids: ids })) as Promise<number>;
  }
  async purge(classId: string, ids: string[]) {
    for (let i = 0; i < ids.length; i += 50) {
      const part = ids.slice(i, i + 50);
      // Les fichiers d'abord : si la suite échoue, la ligne reste et on recommence.
      await ok(this.sb.storage.from('photos').remove(part.flatMap((id) => allPaths(classId, id))));
      await ok(this.sb.from('photos').delete().in('id', part));
    }
  }
  async discardUpload(classId: string, id: string) {
    await ok(this.sb.storage.from('photos').remove(allPaths(classId, id)));
  }
  async setFavorite(photoId: string, on: boolean) {
    if (!on) return void (await ok(this.sb.from('favorites').delete().eq('photo_id', photoId)));
    await ok(this.sb.from('favorites').insert({ photo_id: photoId })).catch((e) => {
      if (e.code !== 'DOUBLON') throw e;
    });
  }

  async addSlot(classId: string, s: Slot) {
    await ok(this.sb.from('slots').insert({ id: s.id, class_id: classId, subject_id: s.subjectId, weekday: s.weekday, starts: s.starts, ends: s.ends }));
  }
  async deleteSlot(id: string) {
    await ok(this.sb.from('slots').delete().eq('id', id));
  }
  async photosSince(classId: string, since: { publishedAfter: string } | { takenFrom: string }) {
    const me = (await this.sb.auth.getSession()).data.session?.user.id;
    const rows = await this.all<any>((a, b) => {
      const q = this.sb.from('photos').select('*').eq('class_id', classId).is('deleted_at', null);
      return ('publishedAfter' in since
        ? q.gt('created_at', since.publishedAfter).or(`author_id.neq.${me},author_id.is.null`)
        : q.gte('taken_on', since.takenFrom)).order('taken_on').order('position').order('id').range(a, b);
    });
    return rows.map(toPhoto);
  }
  async markSeen(classId: string, at: string) {
    await ok(this.sb.rpc('mark_seen', { p_class: classId, p_at: at }));
  }
  async roomNotes(classId: string, roomId: string) {
    const [onPhotos, onRoom] = await Promise.all([
      this.all<any>((a, b) => this.sb.from('notes').select('*, photos!inner(room_id)').eq('class_id', classId)
        .eq('photos.room_id', roomId).order('created_at').order('id').range(a, b)),
      this.all<any>((a, b) => this.sb.from('notes').select('*').eq('room_id', roomId).order('created_at').order('id').range(a, b)),
    ]);
    return [...onRoom, ...onPhotos].map(toNote);
  }
  async openReports(classId: string) {
    const rows = await ok<any[]>(this.sb.from('notes').select('*, photos!inner(room_id)').eq('class_id', classId)
      .eq('kind', 'signalement').is('resolved_at', null).order('created_at').limit(100));
    return rows.map((r) => ({ ...toNote(r), roomId: r.photos.room_id as string }));
  }
  async addNote(classId: string, n: NoteDraft) {
    await ok(this.sb.from('notes').insert({ id: n.id, class_id: classId, photo_id: n.photoId, room_id: n.roomId, kind: n.kind, body: n.body.trim() }));
  }
  async resolveNote(id: string, resolved: boolean) {
    await ok(this.sb.rpc('resolve_note', { p_note: id, p_resolved: resolved }));
  }
  async deleteNote(id: string) {
    await ok(this.sb.from('notes').delete().eq('id', id));
  }

  pushKey() {
    return ok<string | null>(this.sb.rpc('push_key'));
  }
  async wakePush() {
    const { error } = await this.sb.functions.invoke('notifier', { body: {} });
    if (error) throw new AppError('Les notifications ne sont pas encore installées pour la classe (voir MISE-EN-LIGNE.md).');
  }
  async savePush(t: PushTarget) {
    await ok(this.sb.rpc('save_push', { p_endpoint: t.endpoint, p_p256dh: t.p256dh, p_auth: t.auth }));
  }
  async dropPush(endpoint: string) {
    await ok(this.sb.from('push_subscriptions').delete().eq('endpoint', endpoint));
  }
  async mutes() {
    return (await ok<any[]>(this.sb.from('mutes').select('subject_id'))).map((m) => m.subject_id as string);
  }
  async setMute(subjectId: string, on: boolean) {
    await ok(on ? this.sb.from('mutes').insert({ subject_id: subjectId }) : this.sb.from('mutes').delete().eq('subject_id', subjectId))
      .catch((e) => { if (e.code !== 'DOUBLON') throw e; });
  }
}
