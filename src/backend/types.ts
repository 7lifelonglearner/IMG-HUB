export type Kind = 'cours' | 'td' | 'correction' | 'tp' | 'epreuve' | 'autre';
export type Role = 'membre' | 'delegue';

export const KINDS: { id: Kind; label: string }[] = [
  { id: 'cours', label: 'Cours' },
  { id: 'td', label: 'TD' },
  { id: 'correction', label: 'Correction' },
  { id: 'tp', label: 'TP' },
  { id: 'epreuve', label: 'Ancienne épreuve' },
  { id: 'autre', label: 'Autre' },
];
export const kindLabel = (k: Kind) => KINDS.find((x) => x.id === k)!.label;

export interface Me {
  id: string;
  name: string;
  pseudo: string | null;
}

export interface MyClass {
  id: string;
  name: string;
  school: string | null;
  code: string;
  role: Role;
}

export interface Member {
  id: string;
  name: string;
  pseudo: string | null;
  role: Role;
  status: 'actif' | 'parti' | 'exclu';
}

export interface Subject {
  id: string;
  name: string;
  teacher: string | null;
  color: number;
  position: number;
  archived: boolean;
}

export interface RoomDraft {
  id: string;
  subjectId: string;
  name: string;
  kind: Kind;
  teacher: string | null;
  heldOn: string; // AAAA-MM-JJ
}

export interface Room extends RoomDraft {
  createdBy: string | null;
  createdAt: string;
  archived: boolean;
  count: number;
  lastPhotoAt: string | null;
  coverId: string | null;
}

export type Media = 'photo' | 'video';
export type VideoMime = 'video/mp4' | 'video/webm';

/** Une vidéo est une « photo » avec media = 'video' : même rangement, même corbeille, même copie Drive. */
export interface PhotoDraft {
  id: string;
  roomId: string;
  takenOn: string;
  position: number;
  width: number;
  height: number;
  bytes: number;
  media?: Media;
  /** Vidéos seulement. */
  mime?: VideoMime | null;
  /** Vidéos seulement, en secondes. */
  duration?: number | null;
}

export interface Photo extends PhotoDraft {
  authorId: string | null;
  createdAt: string;
  deletedAt: string | null;
  deletedBy: string | null;
}

/** Créneau de l'emploi du temps. 1 = lundi ; heures « HH:MM ». */
export interface Slot { id: string; subjectId: string; weekday: number; starts: string; ends: string }

export type NoteKind = 'commentaire' | 'illisible' | 'signalement' | 'manque';
export interface NoteDraft { id: string; kind: NoteKind; photoId: string | null; roomId: string | null; body: string }
export interface Note extends NoteDraft { authorId: string | null; createdAt: string; resolved: boolean }

export interface PushTarget { endpoint: string; p256dh: string; auth: string }

export interface ClassData {
  members: Member[];
  subjects: Subject[];
  rooms: Room[];
  favorites: string[];
  slots: Slot[];
  /** Photos des autres pas encore vues. */
  news: { seenAt: string; count: number };
  /** Signalements à traiter (délégués). */
  reports: number;
  /** Clé publique des notifications, ou null si elles ne sont pas installées. */
  pushKey: string | null;
}
export const EMPTY_CLASS: ClassData = {
  members: [], subjects: [], rooms: [], favorites: [], slots: [], news: { seenAt: '', count: 0 }, reports: 0, pushKey: null,
};

export type Size = 'full' | 'thumb';

/**
 * Tout ce que l'appli demande au serveur. Deux versions : supabase.ts (réelle)
 * et demo.ts (mode essai). Pour passer les photos chez Cloudflare R2, seules
 * upload, download et purge changent.
 */
export interface Backend {
  currentUser(): Promise<Me | null>;
  onSignedOut(cb: () => void): void;
  signUp(pseudo: string, password: string, name: string): Promise<Me>;
  signIn(pseudo: string, password: string): Promise<Me>;
  signInGoogle(): Promise<void>;
  signOut(): Promise<void>;
  useResetCode(pseudo: string, code: string, password: string): Promise<boolean>;
  changePassword(password: string): Promise<void>;
  renameMe(name: string): Promise<void>;

  myClasses(): Promise<MyClass[]>;
  classPreview(code: string): Promise<string | null>;
  createClass(name: string, school: string, subjects: string[]): Promise<string>;
  joinClass(code: string): Promise<string>;
  leaveClass(classId: string): Promise<void>;
  renameClass(classId: string, name: string, school: string): Promise<void>;
  renewCode(classId: string): Promise<string>;
  setRole(classId: string, userId: string, role: Role): Promise<void>;
  setExcluded(classId: string, userId: string, excluded: boolean): Promise<void>;
  createResetCode(classId: string, userId: string): Promise<string>;

  classData(classId: string): Promise<ClassData>;
  classBytes(classId: string): Promise<number>;
  saveSubject(classId: string, s: Subject, isNew: boolean): Promise<void>;
  deleteSubject(id: string): Promise<void>;
  createRoom(classId: string, r: RoomDraft): Promise<void>;
  updateRoom(r: RoomDraft): Promise<void>;
  archiveRoom(id: string, archived: boolean): Promise<void>;
  deleteRoom(id: string): Promise<void>;

  photos(roomId: string): Promise<Photo[]>;
  photosByIds(classId: string, ids: string[]): Promise<Photo[]>;
  trash(classId: string): Promise<Photo[]>;
  upload(classId: string, id: string, size: Size, blob: Blob): Promise<void>;
  download(classId: string, id: string, size: Size): Promise<Blob>;
  /** Adresse à donner au lecteur vidéo. Lue au fil de l'eau, jamais téléchargée d'un bloc. */
  videoUrl(classId: string, p: Photo): Promise<string>;
  addPhoto(classId: string, p: PhotoDraft): Promise<void>;
  arrange(ids: string[], change: { roomId?: string; takenOn?: string; position?: number }): Promise<void>;
  trashPhotos(ids: string[]): Promise<number>;
  restorePhotos(ids: string[]): Promise<number>;
  /** Efface pour de bon, fichiers compris. Seulement depuis la corbeille. */
  purge(classId: string, ids: string[]): Promise<void>;
  discardUpload(classId: string, id: string): Promise<void>;
  setFavorite(photoId: string, on: boolean): Promise<void>;

  addSlot(classId: string, s: Slot): Promise<void>;
  deleteSlot(id: string): Promise<void>;
  /** Photos publiées après un instant, ou prises à partir d'un jour (absence). */
  photosSince(classId: string, since: { publishedAfter: string } | { takenFrom: string }): Promise<Photo[]>;
  markSeen(classId: string, at: string): Promise<void>;
  roomNotes(classId: string, roomId: string): Promise<Note[]>;
  openReports(classId: string): Promise<(Note & { roomId: string })[]>;
  addNote(classId: string, n: NoteDraft): Promise<void>;
  resolveNote(id: string, resolved: boolean): Promise<void>;
  deleteNote(id: string): Promise<void>;

  pushKey(): Promise<string | null>;
  /** Demande l'envoi des notifications en attente. Au premier appel, crée les clés. */
  wakePush(): Promise<void>;
  savePush(t: PushTarget): Promise<void>;
  dropPush(endpoint: string): Promise<void>;
  mutes(): Promise<string[]>;
  setMute(subjectId: string, on: boolean): Promise<void>;
}
