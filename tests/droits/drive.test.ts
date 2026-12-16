/**
 * drive/Code.gs exécuté tel quel contre le Supabase local. Seuls les services
 * Google (Drive, propriétés, verrou) sont imités en mémoire ; les requêtes
 * vers Supabase sont réelles.
 */
import { beforeAll, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';

const bin = process.env.SUPABASE_BIN;
const status = JSON.parse(execFileSync(bin ?? 'npx', [...(bin ? [] : ['supabase']), 'status', '-o', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
const URL_ = 'http://127.0.0.1:54321';
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const dir = mkdtempSync(join(tmpdir(), 'imghub-'));

// ------------------------------------------------------------ Faux services Google
class Blob_ {
  constructor(public b: Buffer, public name = '') {}
  setName(n: string) { this.name = n; return this; }
  getBytes() { return this.b; }
}
let next = 1;
const all = new Map<string, Node_>();
class Node_ {
  id = `g${next++}`; trashed = false;
  constructor(public name: string, public parent: Node_ | null, public blob?: Blob_) { all.set(this.id, this); }
  getId() { return this.id; } getName() { return this.name; } setName(n: string) { this.name = n; }
  isTrashed() { return this.trashed; } setTrashed(t: boolean) { this.trashed = t; }
  createFolder(n: string) { return new Node_(n, this); }
  createFile(b: Blob_) { return new Node_(b.name, this, b); }
  moveTo(p: Node_) { this.parent = p; }
  getBlob() { return this.blob!; } getSize() { return this.blob!.b.length; }
  get path(): string { return this.parent ? `${this.parent.path}/${this.name}` : ''; }
}
const root = new Node_('', null);
const get = (id: string) => { const n = all.get(id); if (!n) throw new Error('introuvable'); return n; };
const props = new Map<string, string>();
function http(url: string, o: any = {}) {
  const out = join(dir, 'r');
  const args = ['-s', '-o', out, '-w', '%{http_code}', '-X', (o.method ?? 'get').toUpperCase(), url];
  for (const [k, v] of Object.entries(o.headers ?? {})) args.push('-H', `${k}: ${v}`);
  if (o.payload) { writeFileSync(join(dir, 'q'), o.payload); args.push('-H', `Content-Type: ${o.contentType}`, '--data-binary', `@${join(dir, 'q')}`); }
  writeFileSync(out, '');
  const code = Number(execFileSync('curl', args, { encoding: 'utf8' }));
  const body = readFileSync(out);
  return { getResponseCode: () => code, getContentText: () => body.toString('utf8'), getBlob: () => new Blob_(body) };
}
const triggers: string[] = [];
const gs: any = vm.createContext({
  console: { log() {}, error() {} }, JSON, Date,
  UrlFetchApp: { fetch: http },
  DriveApp: { getRootFolder: () => root, getFolderById: get, getFileById: get },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => props.set(k, v) }) },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  ScriptApp: { getProjectTriggers: () => [], newTrigger: (f: string) => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => triggers.push(f) }) }) }) },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t: string) => ({ setMimeType: () => JSON.parse(t) }) },
  Utilities: { base64Encode: (b: Buffer) => b.toString('base64'), formatDate: (d: Date) => d.toISOString().slice(11, 19).replace(':', 'h').replace(':', 'm') },
});
vm.runInContext(readFileSync('drive/Code.gs', 'utf8'), gs);
const pass = () => { gs.dossiersVus_ = {}; gs.copier(); }; // chaque passage Google repart de zéro
const files = () => [...all.values()].filter((n) => n.blob && !n.trashed);

const must = async (q: PromiseLike<{ data: any; error: any }>) => { const { data, error } = await q; if (error) throw new Error(JSON.stringify(error)); return data; };
const psql = (sql: string) => execFileSync('psql', [status.DB_URL, '-tAc', sql], { encoding: 'utf8' }).trim();

let pseudoRobot = '';
let robot: SupabaseClient, awa: SupabaseClient, out: SupabaseClient, cls: string, room: string, room2: string, id: string;
const content = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(5000, 7), Buffer.from([0xff, 0xd9])]);

beforeAll(async () => {
  psql('update private.settings set open_classes = true; truncate private.drive_deletions; delete from public.photos; truncate private.drive_deletions');
  const run = Math.random().toString(36).slice(2, 7);
  const sign = async (n: string) => {
    const sb = createClient(URL_, status.PUBLISHABLE_KEY, opts);
    await must(sb.auth.signUp({ email: `${n}.${run}@img-hub.invalid`, password: 'motdepasse1', options: { data: { name: 'Awa N/diaye' } } }));
    return sb;
  };
  [awa, out, robot] = await Promise.all([sign('drive-awa'), sign('drive-out'), sign('robot')]);
  pseudoRobot = `robot.${run}`;
  // Ce que fait la dernière étape de drive/LISEZMOI.md
  psql(`update private.settings set drive_account = (select id from public.profiles where pseudo = '${pseudoRobot}')`);
  cls = await must(awa.rpc('create_class', { p_name: 'L3 GC' }));
  const s = (await must(awa.from('subjects').insert({ class_id: cls, name: 'Sols' }).select().single())).id;
  room = (await must(awa.from('rooms').insert({ class_id: cls, subject_id: s, name: 'TD 1' }).select().single())).id;
  room2 = (await must(awa.from('rooms').insert({ class_id: cls, subject_id: s, name: 'TD 2' }).select().single())).id;
  id = crypto.randomUUID();
  for (const x of ['', '.min']) await must(awa.storage.from('photos').upload(`${cls}/${id}${x}.jpg`, new Blob([content], { type: 'image/jpeg' }), { contentType: 'image/jpeg' }));
  await must(awa.from('photos').insert({ id, class_id: cls, room_id: room, taken_on: '2026-12-14', position: 1, width: 4, height: 3, bytes: 5004 }));
}, 60_000);

const ask = async (sb: SupabaseClient | null, photo = id) =>
  gs.doPost({ postData: { contents: JSON.stringify({ photo, jeton: sb ? (await sb.auth.getSession()).data.session!.access_token : 'faux' }) } });

it('sans clés : message clair', () => {
  props.set('SUPABASE_URL', `${URL_}/`).set('SUPABASE_PUBLIQUE', status.PUBLISHABLE_KEY).set('DRIVE_PSEUDO', pseudoRobot);
  expect(() => gs.installer()).toThrow(/Il manque DRIVE_MOT_DE_PASSE/);
  props.set('DRIVE_MOT_DE_PASSE', 'faux-mot-de-passe');
  expect(() => gs.installer()).toThrow(/Supabase 400/);
  props.set('DRIVE_MOT_DE_PASSE', 'motdepasse1');
});
it('copie la photo à l’identique, rangée par classe, matière, salon et date', () => {
  gs.installer();
  expect(triggers).toEqual(['copier']);
  expect(files()).toHaveLength(1);
  expect(files()[0].path).toMatch(/^\/IMG-HUB\/L3 GC\/Sols\/TD 1\/2026-12-14\/\d\dh\d\dm\d\d Awa N diaye\.jpg$/);
  expect(files()[0].blob!.b.equals(content)).toBe(true);
});
it('le compte du script ne peut rien faire d’autre', async () => {
  const path = `${cls}/${id}`;
  expect(await must(robot.from('photos').select())).toEqual([]);
  expect(await must(robot.from('classes').select())).toEqual([]);
  expect((await robot.storage.from('photos').remove([`${path}.min.jpg`])).data ?? []).toEqual([]); // jamais la miniature
  expect((await robot.storage.from('photos').upload(`${cls}/${crypto.randomUUID()}.jpg`, new Blob([content], { type: 'image/jpeg' }), { contentType: 'image/jpeg' })).error).toBeTruthy();
  expect(await must(robot.rpc('trash_photos', { p_ids: [id] }))).toBe(0);
  const fresh = crypto.randomUUID(); // pas encore copiée : impossible à retirer
  await must(awa.storage.from('photos').upload(`${cls}/${fresh}.jpg`, new Blob([content], { type: 'image/jpeg' }), { contentType: 'image/jpeg' }));
  await must(awa.from('photos').insert({ id: fresh, class_id: cls, room_id: room, position: 2, width: 4, height: 3, bytes: 5004 }));
  expect((await robot.storage.from('photos').remove([`${cls}/${fresh}.jpg`])).data ?? []).toEqual([]);
  await must(awa.rpc('trash_photos', { p_ids: [fresh] }));
  await must(awa.storage.from('photos').remove([`${cls}/${fresh}.jpg`]));
  await must(awa.from('photos').delete().eq('id', fresh));
});
it('aucune session ne s’accumule', () => {
  pass(); pass(); pass();
  // une seule : celle ouverte par ce test à l'inscription
  expect(psql(`select count(*) from auth.sessions where user_id = (select id from public.profiles where pseudo = '${pseudoRobot}')`)).toBe('1');
});
it('un deuxième passage ne recopie rien', () => {
  pass();
  expect(files()).toHaveLength(1);
});
it('suit un déplacement et un salon renommé, sans dossier en double', async () => {
  await must(awa.from('rooms').update({ name: 'TD 2 corrigé' }).eq('id', room2));
  await must(awa.from('photos').update({ room_id: room2 }).eq('id', id));
  pass();
  expect(files()[0].path).toMatch(/\/TD 2 corrigé\/2026-12-14\//);
  await must(awa.from('photos').update({ taken_on: '2026-12-15' }).eq('id', id));
  pass();
  expect(files()[0].path).toMatch(/\/TD 2 corrigé\/2026-12-15\//);
  expect([...all.values()].filter((n) => n.name === 'IMG-HUB')).toHaveLength(1);
});
it('copie jetée à la main : refaite toute seule', async () => {
  files()[0].setTrashed(true);
  gs.PLAFOND_OCTETS = 0; // force une relecture de la copie
  pass();
  expect(files()).toHaveLength(1);
  expect(files()[0].blob!.b.equals(content)).toBe(true);
});
it('Supabase plein : l’original part, la miniature reste, et l’appli le retrouve dans le Drive', async () => {
  pass();
  expect((await awa.storage.from('photos').download(`${cls}/${id}.jpg`)).error).toBeTruthy();
  await must(awa.storage.from('photos').download(`${cls}/${id}.min.jpg`));
  const r = await ask(awa);
  expect(r.ok).toBe(true);
  expect(Buffer.from(r.image, 'base64').equals(content)).toBe(true);
});
it('le Drive ne répond ni à un inconnu, ni à quelqu’un d’une autre classe', async () => {
  expect(await ask(null)).toEqual({ ok: false });
  expect(await ask(out)).toEqual({ ok: false });
  expect(await ask(awa, "x' or 1=1")).toEqual({ ok: false });
});
it('effacement définitif dans l’appli : la copie part à la corbeille du Drive', async () => {
  await must(awa.rpc('trash_photos', { p_ids: [id] }));
  pass();
  expect(files()).toHaveLength(1); // encore restaurable dans l'appli
  await must(awa.storage.from('photos').remove([`${cls}/${id}.jpg`, `${cls}/${id}.min.jpg`]));
  await must(awa.from('photos').delete().eq('id', id));
  pass();
  expect(files()).toHaveLength(0);
});
