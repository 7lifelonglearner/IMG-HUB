/**
 * Droits vérifiés contre un vrai Supabase local, avec la clé publique seulement :
 * exactement ce que pourrait faire quelqu'un qui contourne l'appli.
 * Lancer : npx supabase start && npm run test:droits
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';

const URL_ = 'http://127.0.0.1:54321';
const status = JSON.parse(execFileSync(process.env.SUPABASE_BIN ?? 'npx', [...(process.env.SUPABASE_BIN ? [] : ['supabase']), 'status', '-o', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
const PUBLIC = status.PUBLISHABLE_KEY as string;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const run = Math.random().toString(36).slice(2, 7);

interface User { sb: SupabaseClient; id: string; pseudo: string }
async function user(name: string): Promise<User> {
  const sb = createClient(URL_, PUBLIC, opts);
  const pseudo = `${name}.${run}`;
  const { data, error } = await sb.auth.signUp({ email: `${pseudo}@img-hub.invalid`, password: 'motdepasse1', options: { data: { name } } });
  if (error) throw error;
  return { sb, id: data.user!.id, pseudo };
}
const must = async (q: PromiseLike<{ data: any; error: any }>) => {
  const { data, error } = await q;
  if (error) throw new Error(JSON.stringify(error));
  return data;
};
const fails = async (q: PromiseLike<{ data: any; error: any }>, match: RegExp = /./) => {
  const { data, error } = await q;
  expect(error, `aurait dû être refusé, reçu ${JSON.stringify(data)}`).toBeTruthy();
  expect(JSON.stringify(error)).toMatch(match);
};
const nothing = async (q: PromiseLike<{ data: any; error: any }>) => {
  const { data, error } = await q;
  if (!error) expect(data ?? []).toEqual([]);
};

const jpg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' });
async function photo(u: User, classId: string, roomId: string, id = crypto.randomUUID()) {
  for (const s of ['', '.min']) await must(u.sb.storage.from('photos').upload(`${classId}/${id}${s}.jpg`, jpg, { contentType: 'image/jpeg' }));
  await must(u.sb.from('photos').insert({ id, class_id: classId, room_id: roomId, position: Date.now(), width: 4, height: 3, bytes: 300000 }));
  return id;
}

let chef: User, awa: User, moussa: User, intrus: User;
let A: string, B: string, code: string, subjectA: string, roomA: string, subjectB: string, roomB: string;

beforeAll(async () => {
  // Deux classes pour vérifier l'étanchéité : on ouvre la création le temps du test
  psql('update private.settings set open_classes = true');
  [chef, awa, moussa, intrus] = await Promise.all(['chef', 'awa', 'moussa', 'intrus'].map(user));
  A = await must(chef.sb.rpc('create_class', { p_name: 'Classe A' }));
  B = await must(intrus.sb.rpc('create_class', { p_name: 'Classe B' }));
  code = (await must(chef.sb.from('classes').select('code').eq('id', A).single())).code;
  for (const u of [awa, moussa]) await must(u.sb.rpc('join_class', { p_code: code.toLowerCase() }));
  subjectA = (await must(chef.sb.from('subjects').insert({ class_id: A, name: 'Sols' }).select().single())).id;
  subjectB = (await must(intrus.sb.from('subjects').insert({ class_id: B, name: 'Béton' }).select().single())).id;
  roomA = (await must(awa.sb.from('rooms').insert({ class_id: A, subject_id: subjectA, name: 'TD 1' }).select().single())).id;
  roomB = (await must(intrus.sb.from('rooms').insert({ class_id: B, subject_id: subjectB, name: 'TD 1' }).select().single())).id;
}, 60_000);

function psql(sql: string) {
  return execFileSync('psql', [status.DB_URL, '-tAc', sql], { encoding: 'utf8' }).trim();
}

describe('sans compte', () => {
  const anon = createClient(URL_, PUBLIC, opts);
  it('ne lit rien', async () => {
    for (const t of ['classes', 'profiles', 'memberships', 'subjects', 'rooms', 'photos', 'favorites']) await fails(anon.from(t).select('*'), /permission denied/);
  });
  it('ne peut appeler que l’aperçu d’invitation', async () => {
    expect(await must(anon.rpc('class_preview', { p_code: code }))).toBe('Classe A');
    expect(await must(anon.rpc('class_preview', { p_code: 'ZZZZZZZZ' }))).toBeNull();
    await fails(anon.rpc('create_class', { p_name: 'Pirate' }), /permission denied/);
    await fails(anon.rpc('join_class', { p_code: code }), /permission denied/);
    await fails(anon.rpc('drive_tasks', { p_limit: 10, p_max_bytes: 0 }), /permission denied/);
  });
  it('ne lit ni n’envoie de fichier', async () => {
    const id = await photo(awa, A, roomA);
    await fails(anon.storage.from('photos').download(`${A}/${id}.jpg`));
    await fails(anon.storage.from('photos').upload(`${A}/${crypto.randomUUID()}.jpg`, jpg));
  });
});

describe('étanchéité entre classes', () => {
  it('un membre de B ne voit rien de A', async () => {
    const id = await photo(awa, A, roomA);
    for (const [t, c] of [['classes', 'id'], ['subjects', 'class_id'], ['rooms', 'class_id'], ['photos', 'class_id'], ['memberships', 'class_id']] as const) {
      expect(await must(intrus.sb.from(t).select('*').eq(c, A))).toEqual([]);
    }
    expect(await must(intrus.sb.from('profiles').select('*').eq('id', awa.id))).toEqual([]);
    await fails(intrus.sb.storage.from('photos').download(`${A}/${id}.jpg`));
    expect(await must(intrus.sb.storage.from('photos').list(A))).toEqual([]);
    expect(await must(intrus.sb.rpc('room_stats', { p_class: A }))).toEqual([]);
    expect(await must(intrus.sb.rpc('class_bytes', { p_class: A }))).toBe(0);
  });
  it('ni n’écrit dans A', async () => {
    await fails(intrus.sb.from('rooms').insert({ class_id: A, subject_id: subjectA, name: 'x' }), /row-level/);
    await fails(intrus.sb.from('rooms').insert({ class_id: B, subject_id: subjectA, name: 'x' }), /foreign key/);
    await fails(intrus.sb.from('photos').insert({ id: crypto.randomUUID(), class_id: A, room_id: roomA, position: 1, width: 1, height: 1, bytes: 1 }), /row-level/);
    await fails(intrus.sb.from('photos').insert({ id: crypto.randomUUID(), class_id: B, room_id: roomA, position: 1, width: 1, height: 1, bytes: 1 }), /foreign key|row-level/);
    await fails(intrus.sb.storage.from('photos').upload(`${A}/${crypto.randomUUID()}.jpg`, jpg));
    await fails(intrus.sb.rpc('set_role', { p_class: A, p_user: intrus.id, p_role: 'delegue' }), /DELEGUE_REQUIS/);
    await fails(intrus.sb.rpc('archive_room', { p_room: roomA, p_archived: true }), /DELEGUE_REQUIS/);
    await fails(intrus.sb.rpc('renew_code', { p_class: A }), /DELEGUE_REQUIS/);
  });
  it('une photo ne peut pas être glissée dans le salon d’une autre classe', async () => {
    const id = await photo(awa, A, roomA);
    await fails(awa.sb.from('photos').update({ room_id: roomB }).eq('id', id));
  });
});

describe('ce qu’un membre ne peut pas falsifier', () => {
  it('auteur, rôle, dates de suppression, champs du Drive', async () => {
    const id = crypto.randomUUID();
    const base = { id, class_id: A, room_id: roomA, position: 1, width: 1, height: 1, bytes: 1 };
    await fails(awa.sb.from('photos').insert({ ...base, author_id: moussa.id }), /permission denied/);
    await fails(awa.sb.from('photos').insert({ ...base, drive_id: 'x' }), /permission denied/);
    await fails(awa.sb.from('rooms').insert({ class_id: A, subject_id: subjectA, name: 'x', created_by: moussa.id }), /permission denied/);
    await photo(awa, A, roomA, id);
    await fails(awa.sb.from('photos').update({ deleted_at: new Date().toISOString() }).eq('id', id), /permission denied/);
    await fails(awa.sb.from('photos').update({ drive_id: 'x' }).eq('id', id), /permission denied/);
    await fails(awa.sb.from('memberships').update({ role: 'delegue' }).eq('user_id', awa.id), /permission denied/);
    await fails(awa.sb.from('memberships').insert({ class_id: B, user_id: awa.id }), /permission denied/);
    await fails(awa.sb.from('profiles').update({ pseudo: 'chef' }).eq('id', awa.id), /permission denied/);
    await fails(awa.sb.from('classes').update({ code: 'AAAAAAAA' }).eq('id', A), /permission denied/);
  });
  it('matières, archivage et gestion des membres sont réservés aux délégués', async () => {
    await fails(awa.sb.from('subjects').insert({ class_id: A, name: 'x' }), /row-level/);
    await nothing(awa.sb.from('subjects').update({ name: 'x' }).eq('id', subjectA).select());
    await nothing(awa.sb.from('subjects').delete().eq('id', subjectA).select());
    await fails(awa.sb.rpc('archive_room', { p_room: roomA, p_archived: true }), /DELEGUE_REQUIS/);
    await fails(awa.sb.rpc('exclude_member', { p_class: A, p_user: moussa.id, p_excluded: true }), /DELEGUE_REQUIS/);
    await fails(awa.sb.rpc('create_reset_code', { p_class: A, p_user: moussa.id }), /DELEGUE_REQUIS/);
  });
  it('les fonctions internes et celles du Drive ne sont pas accessibles', async () => {
    await fails(awa.sb.rpc('drive_tasks', { p_limit: 10, p_max_bytes: 0 }), /COMPTE_DRIVE_REQUIS/);
    await fails(awa.sb.rpc('drive_done', { p_task: 'liberer', p_photo: crypto.randomUUID(), p_drive_id: 'x', p_room: null, p_day: null }), /COMPTE_DRIVE_REQUIS/);
    await fails(awa.sb.schema('private' as never).from('reset_codes').select('*'));
  });
});

describe('salons', () => {
  it('chacun modifie les siens, le délégué modifie tout', async () => {
    const r = (await must(moussa.sb.from('rooms').insert({ class_id: A, subject_id: subjectA, name: 'Salon de Moussa' }).select().single())).id;
    expect(await must(awa.sb.from('rooms').update({ name: 'vol' }).eq('id', r).select())).toEqual([]);
    expect(await must(moussa.sb.from('rooms').update({ name: 'TD 3' }).eq('id', r).select())).toHaveLength(1);
    expect(await must(chef.sb.from('rooms').update({ name: 'TD 3 corrigé' }).eq('id', r).select())).toHaveLength(1);
    expect(await must(awa.sb.from('rooms').delete().eq('id', r).select())).toEqual([]);
    expect(await must(moussa.sb.from('rooms').delete().eq('id', r).select())).toHaveLength(1);
  });
  it('un salon avec des photos ne se supprime pas', async () => {
    await photo(awa, A, roomA);
    await fails(chef.sb.from('rooms').delete().eq('id', roomA), /foreign key/);
  });
  it('un salon archivé n’accepte plus de photos', async () => {
    const r = (await must(awa.sb.from('rooms').insert({ class_id: A, subject_id: subjectA, name: 'Vieux' }).select().single())).id;
    const id = await photo(awa, A, roomA);
    await must(chef.sb.rpc('archive_room', { p_room: r, p_archived: true }));
    await fails(awa.sb.from('photos').insert({ id: crypto.randomUUID(), class_id: A, room_id: r, position: 1, width: 1, height: 1, bytes: 1 }), /row-level/);
    await fails(awa.sb.from('photos').update({ room_id: r }).eq('id', id), /row-level/);
  });
});

describe('photos et corbeille', () => {
  it('un renvoi de la même photo ne crée pas de doublon', async () => {
    const id = await photo(awa, A, roomA);
    await fails(awa.sb.storage.from('photos').upload(`${A}/${id}.jpg`, jpg), /exists|409/);
    await fails(awa.sb.from('photos').insert({ id, class_id: A, room_id: roomA, position: 1, width: 1, height: 1, bytes: 1 }), /23505/);
  });
  it('un membre ne range ni ne supprime la photo d’un autre', async () => {
    const id = await photo(awa, A, roomA);
    expect(await must(moussa.sb.from('photos').update({ position: 0 }).eq('id', id).select())).toEqual([]);
    expect(await must(moussa.sb.rpc('trash_photos', { p_ids: [id] }))).toBe(0);
    expect(await must(awa.sb.rpc('trash_photos', { p_ids: [id] }))).toBe(1);
  });
  it('à la corbeille : cachée aux autres, fichier compris, puis restaurable', async () => {
    const id = await photo(awa, A, roomA);
    await must(awa.sb.rpc('trash_photos', { p_ids: [id] }));
    expect(await must(moussa.sb.from('photos').select().eq('id', id))).toEqual([]);
    await fails(moussa.sb.storage.from('photos').download(`${A}/${id}.jpg`));
    await must(awa.sb.storage.from('photos').download(`${A}/${id}.jpg`));
    await must(chef.sb.storage.from('photos').download(`${A}/${id}.jpg`));
    expect(await must(moussa.sb.rpc('restore_photos', { p_ids: [id] }))).toBe(0);
    expect(await must(awa.sb.rpc('restore_photos', { p_ids: [id] }))).toBe(1);
    await must(moussa.sb.storage.from('photos').download(`${A}/${id}.jpg`));
  });
  it('supprimée par un délégué, l’auteur ne peut ni la remettre ni l’effacer', async () => {
    const id = await photo(awa, A, roomA);
    await must(chef.sb.rpc('trash_photos', { p_ids: [id] }));
    expect(await must(awa.sb.rpc('restore_photos', { p_ids: [id] }))).toBe(0);
    expect(await must(awa.sb.from('photos').delete().eq('id', id).select())).toEqual([]);
    expect(await must(chef.sb.rpc('restore_photos', { p_ids: [id] }))).toBe(1);
  });
  it('l’effacement définitif passe obligatoirement par la corbeille', async () => {
    const id = await photo(awa, A, roomA);
    const files = [`${A}/${id}.jpg`, `${A}/${id}.min.jpg`];
    expect(await must(awa.sb.from('photos').delete().eq('id', id).select())).toEqual([]);
    expect(await must(chef.sb.storage.from('photos').remove(files))).toEqual([]);
    await must(awa.sb.storage.from('photos').download(files[0]));
    await must(awa.sb.rpc('trash_photos', { p_ids: [id] }));
    expect(await must(moussa.sb.storage.from('photos').remove(files))).toEqual([]);
    expect(await must(awa.sb.storage.from('photos').remove(files))).toHaveLength(2);
    expect(await must(awa.sb.from('photos').delete().eq('id', id).select())).toHaveLength(1);
  });
  it('un envoi resté sans photo peut être nettoyé par son auteur seulement', async () => {
    const path = `${A}/${crypto.randomUUID()}.jpg`;
    await must(awa.sb.storage.from('photos').upload(path, jpg, { contentType: 'image/jpeg' }));
    expect(await must(moussa.sb.storage.from('photos').remove([path]))).toEqual([]);
    expect(await must(awa.sb.storage.from('photos').remove([path]))).toHaveLength(1);
  });
  it('refuse les chemins tordus, les autres formats et les gros fichiers', async () => {
    for (const p of [`${A}/photo.jpg`, `${A}/../${B}/${crypto.randomUUID()}.jpg`, `${crypto.randomUUID()}.jpg`, `${A}/${crypto.randomUUID()}.html`]) {
      await fails(awa.sb.storage.from('photos').upload(p, jpg, { contentType: 'image/jpeg' }));
    }
    await fails(awa.sb.storage.from('photos').upload(`${A}/${crypto.randomUUID()}.jpg`, new Blob(['<script>'], { type: 'text/html' }), { contentType: 'text/html' }), /mime|type/i);
    await fails(awa.sb.storage.from('photos').upload(`${A}/${crypto.randomUUID()}.jpg`, new Blob([new Uint8Array(3_100_000)], { type: 'image/jpeg' }), { contentType: 'image/jpeg' }), /size|413|large/i);
  });
  it('les favoris sont privés', async () => {
    const id = await photo(awa, A, roomA);
    await must(awa.sb.from('favorites').insert({ photo_id: id }));
    expect(await must(moussa.sb.from('favorites').select())).toEqual([]);
    await fails(intrus.sb.from('favorites').insert({ photo_id: id }), /row-level/);
  });
});

describe('membres et délégués', () => {
  it('la classe garde toujours un délégué', async () => {
    await fails(chef.sb.rpc('leave_class', { p_class: A }), /DERNIER_DELEGUE/);
    await fails(chef.sb.rpc('set_role', { p_class: A, p_user: chef.id, p_role: 'membre' }), /DERNIER_DELEGUE/);
    await fails(chef.sb.rpc('exclude_member', { p_class: A, p_user: chef.id, p_excluded: true }), /DERNIER_DELEGUE/);
  });
  it('même si deux délégués se retirent au même instant', async () => {
    await must(chef.sb.rpc('set_role', { p_class: A, p_user: awa.id, p_role: 'delegue' }));
    await Promise.all([
      chef.sb.rpc('set_role', { p_class: A, p_user: chef.id, p_role: 'membre' }),
      awa.sb.rpc('set_role', { p_class: A, p_user: awa.id, p_role: 'membre' }),
    ]);
    const left = psql(`select count(*) from public.memberships where class_id = '${A}' and role = 'delegue'`);
    expect(left).toBe('1');
    psql(`update public.memberships set role = case when user_id = '${chef.id}' then 'delegue' else 'membre' end where class_id = '${A}'`);
  });
  it('un membre exclu perd tout et ne revient pas avec le code', async () => {
    const u = await user('exclu');
    await must(u.sb.rpc('join_class', { p_code: code }));
    const id = await photo(u, A, roomA);
    await must(chef.sb.rpc('exclude_member', { p_class: A, p_user: u.id, p_excluded: true }));
    expect(await must(u.sb.from('photos').select())).toEqual([]);
    await fails(u.sb.storage.from('photos').download(`${A}/${id}.jpg`));
    expect(await must(u.sb.rpc('trash_photos', { p_ids: [id] }))).toBe(0);
    await fails(u.sb.rpc('join_class', { p_code: code }), /EXCLU/);
    await must(u.sb.rpc('leave_class', { p_class: A }));
    await fails(u.sb.rpc('join_class', { p_code: code }), /EXCLU/);
    await must(chef.sb.rpc('exclude_member', { p_class: A, p_user: u.id, p_excluded: false }));
    expect((await must(u.sb.from('photos').select())).length).toBeGreaterThan(0);
  });
  it('changer le code invalide l’ancien', async () => {
    const next = await must(chef.sb.rpc('renew_code', { p_class: A }));
    expect(next).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    const u = await user('tard');
    await fails(u.sb.rpc('join_class', { p_code: code }), /CODE_INCONNU/);
    code = next;
    await must(u.sb.rpc('join_class', { p_code: ` ${code.slice(0, 4)} ${code.slice(4)} ` }));
  });
  it('la création se ferme après la première classe', async () => {
    psql('update private.settings set open_classes = false');
    const u = await user('curieux');
    await fails(u.sb.rpc('create_class', { p_name: 'Remplir le stockage' }), /CREATION_FERMEE/);
    psql('update private.settings set open_classes = true');
  });
});

describe('mot de passe oublié', () => {
  it('code du délégué, nouveau mot de passe, ancien refusé, code à usage unique', async () => {
    const u = await user('oublieux');
    await must(u.sb.rpc('join_class', { p_code: code }));
    const reset = await must(chef.sb.rpc('create_reset_code', { p_class: A, p_user: u.id }));
    const anon = createClient(URL_, PUBLIC, opts);
    expect(await must(anon.rpc('use_reset_code', { p_pseudo: u.pseudo, p_code: 'AAAAAAAA', p_password: 'nouveaumdp1' }))).toBe(false);
    await fails(anon.rpc('use_reset_code', { p_pseudo: u.pseudo, p_code: reset, p_password: 'court' }), /MOT_DE_PASSE_COURT/);
    expect(await must(anon.rpc('use_reset_code', { p_pseudo: u.pseudo, p_code: reset.toLowerCase(), p_password: 'nouveaumdp1' }))).toBe(true);
    expect(await must(anon.rpc('use_reset_code', { p_pseudo: u.pseudo, p_code: reset, p_password: 'encoreunautre' }))).toBe(false);
    const email = `${u.pseudo}@img-hub.invalid`;
    await fails(anon.auth.signInWithPassword({ email, password: 'motdepasse1' }) as never, /invalid/i);
    await must(anon.auth.signInWithPassword({ email, password: 'nouveaumdp1' }) as never);
    // Les appareils déjà connectés sont déconnectés
    const { error } = await u.sb.auth.refreshSession();
    expect(error).toBeTruthy();
  });
  it('bloqué après 5 essais', async () => {
    const reset = await must(chef.sb.rpc('create_reset_code', { p_class: A, p_user: moussa.id }));
    const anon = createClient(URL_, PUBLIC, opts);
    for (let i = 0; i < 5; i++) expect(await must(anon.rpc('use_reset_code', { p_pseudo: moussa.pseudo, p_code: 'AAAAAAAA', p_password: 'nouveaumdp1' }))).toBe(false);
    expect(await must(anon.rpc('use_reset_code', { p_pseudo: moussa.pseudo, p_code: reset, p_password: 'nouveaumdp1' }))).toBe(false);
  });
  it('un délégué n’entre pas dans une autre classe par ce moyen', async () => {
    const codeB = (await must(intrus.sb.from('classes').select('code').eq('id', B).single())).code;
    const u = await user('double');
    await must(u.sb.rpc('join_class', { p_code: code }));
    await must(u.sb.rpc('join_class', { p_code: codeB }));
    await fails(intrus.sb.rpc('create_reset_code', { p_class: B, p_user: u.id }), /AUTRE_CLASSE/);
    await fails(chef.sb.rpc('create_reset_code', { p_class: A, p_user: intrus.id }), /MEMBRE_INCONNU/);
  });
});

describe('inscription', () => {
  it('refuse un pseudo déjà pris ou mal formé', async () => {
    const sb = createClient(URL_, PUBLIC, opts);
    await fails(sb.auth.signUp({ email: `${awa.pseudo}@img-hub.invalid`, password: 'motdepasse1' }) as never, /already/);
    await fails(sb.auth.signUp({ email: `a@img-hub.invalid`, password: 'motdepasse1' }) as never);
  });
});

describe('file de travail du Drive', () => {
  it('copier, déplacer, libérer, effacer', async () => {
    const robot = await user('robot');
    psql(`update private.settings set drive_account = '${robot.id}'`);
    const admin = robot.sb;
    const tasks = async (max = 1e12) => (await must(admin.rpc('drive_tasks', { p_limit: 200, p_max_bytes: max }))) as any[];
    const id = await photo(awa, A, roomA);
    const t = (await tasks()).find((x) => x.photo_id === id);
    expect(t).toMatchObject({ task: 'copier', class_name: 'Classe A', subject_name: 'Sols', room_name: 'TD 1', author: 'awa' });
    await must(admin.rpc('drive_done', { p_task: 'copier', p_photo: id, p_drive_id: 'D1', p_room: t.room_id, p_day: t.taken_on }));
    expect((await tasks()).some((x) => x.photo_id === id)).toBe(false);
    await must(awa.sb.from('photos').update({ taken_on: '2026-01-05' }).eq('id', id));
    expect((await tasks()).find((x) => x.photo_id === id)?.task).toBe('deplacer');
    await must(admin.rpc('drive_done', { p_task: 'deplacer', p_photo: id, p_drive_id: 'D1', p_room: t.room_id, p_day: '2026-01-05' }));
    expect((await tasks(0)).find((x) => x.photo_id === id)?.task).toBe('liberer');
    await must(admin.rpc('drive_done', { p_task: 'liberer', p_photo: id, p_drive_id: 'D1', p_room: null, p_day: null }));
    expect((await tasks(0)).some((x) => x.photo_id === id)).toBe(false);
    await must(awa.sb.rpc('trash_photos', { p_ids: [id] }));
    await must(awa.sb.from('photos').delete().eq('id', id));
    expect((await tasks()).find((x) => x.drive_id === 'D1')?.task).toBe('effacer');
    await must(admin.rpc('drive_done', { p_task: 'effacer', p_photo: null, p_drive_id: 'D1', p_room: null, p_day: null }));
    expect((await tasks()).some((x) => x.drive_id === 'D1')).toBe(false);
  });
});
