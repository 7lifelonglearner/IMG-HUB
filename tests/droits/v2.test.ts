/** Droits de la V2 et envoi des notifications, contre le Supabase local. */
import { beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
import { createECDH, randomBytes, webcrypto } from 'node:crypto';
// @ts-ignore pas de types : bibliothèque de référence, pour vérifier notre chiffrement
import * as ece from 'http_ece';
import { run as notify } from '../../supabase/functions/notifier/index';

const bin = process.env.SUPABASE_BIN;
const st = JSON.parse(execFileSync(bin ?? 'npx', [...(bin ? [] : ['supabase']), 'status', '-o', 'json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
const URL_ = 'http://127.0.0.1:54321';
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const psql = (s: string) => execFileSync('psql', [st.DB_URL, '-tAc', s], { encoding: 'utf8' }).trim();
const must = async (q: PromiseLike<any>) => { const { data, error } = await q; if (error) throw new Error(JSON.stringify(error)); return data; };
const fails = async (q: PromiseLike<any>, m: RegExp) => { const { error } = await q; expect(JSON.stringify(error)).toMatch(m); };
const tag = Math.random().toString(36).slice(2, 7);
interface U { sb: SupabaseClient; id: string; name: string }
const user = async (name: string): Promise<U> => {
  const sb = createClient(URL_, st.PUBLISHABLE_KEY, opts);
  const d = await must(sb.auth.signUp({ email: `${name}.${tag}@img-hub.invalid`, password: 'motdepasse1', options: { data: { name } } }));
  return { sb, id: d.user.id, name };
};
let chef: U, awa: U, bob: U, out: U, A: string, S: string, R: string;
const photo = async (u: U, id = crypto.randomUUID()) => { await must(u.sb.from('photos').insert({ id, class_id: A, room_id: R, position: 1, width: 4, height: 3, bytes: 9 })); return id; };
const note = (u: U, o: object) => u.sb.from('notes').insert({ id: crypto.randomUUID(), class_id: A, ...o });

beforeAll(async () => {
  psql('update private.settings set open_classes = true, push_public = null, push_private = null; delete from private.notices');
  [chef, awa, bob, out] = await Promise.all(['v2chef', 'v2awa', 'v2bob', 'v2out'].map(user));
  A = await must(chef.sb.rpc('create_class', { p_name: 'V2' }));
  await must(out.sb.rpc('create_class', { p_name: 'Autre' }));
  const { code } = await must(chef.sb.from('classes').select('code').eq('id', A).single());
  for (const u of [awa, bob]) await must(u.sb.rpc('join_class', { p_code: code }));
  S = (await must(chef.sb.from('subjects').insert({ class_id: A, name: 'Sols' }).select().single())).id;
  R = (await must(awa.sb.from('rooms').insert({ class_id: A, subject_id: S, name: 'TD 1' }).select().single())).id;
}, 60_000);

it('emploi du temps : écrit par le délégué, lu par la classe seulement', async () => {
  const slot = { class_id: A, subject_id: S, weekday: 3, starts: '08:00', ends: '10:00' };
  await must(chef.sb.from('slots').insert(slot));
  await fails(awa.sb.from('slots').insert(slot), /row-level/);
  await fails(chef.sb.from('slots').insert({ ...slot, ends: '07:00' }), /check/);
  expect(await must(awa.sb.from('slots').select())).toHaveLength(1);
  expect(await must(out.sb.from('slots').select())).toEqual([]);
});

it('ce que j’ai raté : les photos des autres depuis la dernière lecture', async () => {
  const news = async (u: U) => (await must(u.sb.rpc('class_news', { p_class: A })))[0];
  await photo(awa);
  expect((await news(bob)).photo_count).toBe(1);
  expect((await news(awa)).photo_count).toBe(0);
  expect(await news(out)).toBeUndefined();
  await must(bob.sb.rpc('mark_seen', { p_class: A, p_at: new Date(Date.now() + 1e9).toISOString() }));
  expect((await news(bob)).photo_count).toBe(0);
  await photo(awa);
  expect((await news(bob)).photo_count).toBe(1);
  await must(bob.sb.rpc('mark_seen', { p_class: A, p_at: '2020-01-01' })); // ne recule jamais
  expect((await news(bob)).photo_count).toBe(1);
  await fails(out.sb.rpc('mark_seen', { p_class: A, p_at: '2026-01-01' }), /MEMBRE_INCONNU/);
  await fails(awa.sb.from('visits').select(), /permission denied/);
});

describe('commentaires et signalements', () => {
  it('lisibles par la classe, pas ailleurs, sans pouvoir signer pour un autre', async () => {
    const p = await photo(awa);
    await must(note(bob, { photo_id: p, kind: 'commentaire', body: 'Erreur de signe ligne 3' }));
    expect(await must(awa.sb.from('notes').select().eq('photo_id', p))).toHaveLength(1);
    expect(await must(out.sb.from('notes').select())).toEqual([]);
    await fails(note(out, { photo_id: p, kind: 'commentaire', body: 'x' }), /row-level/);
    await fails(note(bob, { photo_id: p, kind: 'commentaire', body: 'x', author_id: awa.id }), /permission denied/);
    await fails(note(bob, { photo_id: p, kind: 'commentaire', body: '  ' }), /check/);
    await fails(note(bob, { kind: 'commentaire', body: 'x' }), /check/);
    await fails(note(bob, { room_id: R, photo_id: p, kind: 'manque', body: 'x' }), /check/);
  });
  it('un signalement n’est vu que par son auteur et les délégués', async () => {
    const p = await photo(awa);
    await must(note(bob, { photo_id: p, kind: 'signalement', body: 'On voit un visage' }));
    const seen = async (u: U) => (await must(u.sb.from('notes').select().eq('photo_id', p))).length;
    expect([await seen(awa), await seen(bob), await seen(chef)]).toEqual([0, 1, 1]);
    const id = psql(`select id from public.notes where photo_id = '${p}'`);
    await fails(bob.sb.rpc('resolve_note', { p_note: id, p_resolved: true }), /NOTE_REFUSEE/);
    await must(chef.sb.rpc('resolve_note', { p_note: id, p_resolved: true }));
  });
  it('« illisible » est réglé par l’auteur de la photo, pas par un tiers', async () => {
    const p = await photo(awa);
    await must(note(chef, { photo_id: p, kind: 'illisible' }));
    const id = psql(`select id from public.notes where photo_id = '${p}'`);
    await fails(bob.sb.rpc('resolve_note', { p_note: id, p_resolved: true }), /NOTE_REFUSEE/);
    await must(awa.sb.rpc('resolve_note', { p_note: id, p_resolved: true }));
    expect(await must(bob.sb.from('notes').delete().eq('id', id).select())).toEqual([]);
  });
  it('photo à la corbeille : ses commentaires disparaissent avec elle', async () => {
    const p = await photo(awa);
    await must(note(bob, { photo_id: p, kind: 'commentaire', body: 'ok' }));
    await must(awa.sb.rpc('trash_photos', { p_ids: [p] }));
    expect(await must(bob.sb.from('notes').select().eq('photo_id', p))).toEqual([]);
    await fails(note(awa, { photo_id: p, kind: 'commentaire', body: 'x' }), /row-level/);
  });
});

describe('notifications', () => {
  const env = { url: URL_, key: st.SERVICE_ROLE_KEY };
  const phones = new Map<string, { who: string; ecdh: ReturnType<typeof createECDH>; auth: Buffer }>();
  const got: { who: string; title: string; body: string; url: string; headers: Record<string, string>; endpoint: string }[] = [];
  let answer = 201;
  const push = async (endpoint: any, o: any) => {
    const p = phones.get(endpoint)!;
    // Déchiffré par la bibliothèque de référence, comme le ferait le téléphone
    const text = ece.decrypt(Buffer.from(o.body), { version: 'aes128gcm', privateKey: p.ecdh, authSecret: p.auth.toString('base64url') }).toString('utf8');
    got.push({ who: p.who, ...JSON.parse(text), headers: o.headers, endpoint });
    return new Response(null, { status: answer });
  };
  const send = async () => { got.length = 0; await notify({ ...env, fetch: push as typeof fetch }); return got.map((g) => g.who).sort(); };
  const subscribe = async (u: U) => {
    const ecdh = createECDH('prime256v1'); ecdh.generateKeys();
    const auth = randomBytes(16), endpoint = `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`;
    phones.set(endpoint, { who: u.name, ecdh, auth });
    await must(u.sb.rpc('save_push', { p_endpoint: endpoint, p_p256dh: ecdh.getPublicKey().toString('base64url'), p_auth: auth.toString('base64url') }));
    return endpoint;
  };

  it('réservées au serveur, et pas d’adresse arbitraire', async () => {
    for (const f of ['push_claim', 'push_drop', 'push_setup']) await fails(awa.sb.rpc(f, f === 'push_drop' ? { p_endpoint: 'x' } : f === 'push_setup' ? { p_public: 'x', p_private: 'x' } : {}), /permission denied/);
    for (const e of ['http://169.254.169.254/', 'https://fcm.googleapis.com.pirate.com/x', 'https://pirate.com/fcm.googleapis.com/']) {
      await fails(awa.sb.rpc('save_push', { p_endpoint: e, p_p256dh: 'a'.repeat(87), p_auth: 'a'.repeat(22) }), /check/);
    }
  });
  it('les clés se créent seules et ne changent plus', async () => {
    expect(await must(awa.sb.rpc('push_key'))).toBeNull();
    await send();
    const k = await must(awa.sb.rpc('push_key'));
    expect(Buffer.from(k, 'base64url')).toHaveLength(65);
    await send();
    expect(await must(awa.sb.rpc('push_key'))).toBe(k);
  });
  it('un envoi de 3 photos = une seule notification par membre, sauf l’auteur', async () => {
    await Promise.all([chef, awa, bob].map(subscribe));
    for (let i = 0; i < 3; i++) await photo(awa);
    expect(await send()).toEqual(['v2bob', 'v2chef']);
    expect(got[0]).toMatchObject({ title: 'Sols', body: 'v2awa a publié 3 photos dans « TD 1 »', url: `#/salon/${R}` });
    // signature vérifiée avec la clé publique annoncée
    const [, jwt, k] = /^vapid t=(.+), k=(.+)$/.exec(got[0].headers.Authorization)!;
    const [h, c, s] = jwt.split('.');
    const key = await webcrypto.subtle.importKey('raw', Buffer.from(k, 'base64url'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    expect(await webcrypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, Buffer.from(s, 'base64url'), Buffer.from(`${h}.${c}`))).toBe(true);
    expect(JSON.parse(Buffer.from(c, 'base64url').toString()).aud).toBe('https://fcm.googleapis.com');
    expect(await send()).toEqual([]); // rien en double
  });
  it('chaque message va à la bonne personne', async () => {
    const p = await photo(awa);
    await send();
    await must(note(bob, { photo_id: p, kind: 'illisible' }));
    expect(await send()).toEqual(['v2awa']);
    await must(note(bob, { photo_id: p, kind: 'signalement', body: 'visage' }));
    expect(await send()).toEqual(['v2chef']);
    expect(got[0].body).not.toContain('v2bob');
    await must(note(bob, { room_id: R, kind: 'manque', body: 'la fin de l’exo 3' }));
    expect(await send()).toEqual(['v2awa']);
    await must(note(bob, { photo_id: p, kind: 'commentaire', body: 'Signe ?' }));
    expect(await send()).toEqual(['v2awa']);
    await must(note(awa, { photo_id: p, kind: 'commentaire', body: 'Oui' }));
    expect(await send()).toEqual(['v2bob']);
  });
  it('matière en sourdine, et téléphone disparu', async () => {
    await must(bob.sb.from('mutes').insert({ subject_id: S }));
    await photo(awa);
    expect(await send()).toEqual(['v2chef']);
    answer = 410;
    await photo(awa);
    await send();
    expect(await must(chef.sb.from('push_subscriptions').select())).toEqual([]);
  });
});
