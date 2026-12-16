/**
 * IMG-HUB, envoi des notifications. Fonction Supabase « notifier », sans réglage ni dépendance.
 *
 * L'appli l'appelle après une publication ou un commentaire. Elle ne reçoit aucun
 * contenu : elle vide la file préparée par la base, qui décide seule du texte et
 * des destinataires. L'appeler sans raison ne fait donc rien.
 */
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const utf8 = (s: string) => new TextEncoder().encode(s);
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
const P256 = { name: 'ECDH', namedCurve: 'P-256' };
const SIGN = { name: 'ECDSA', namedCurve: 'P-256' };

async function hkdf(salt: Uint8Array, secret: Uint8Array, info: Uint8Array, length: number) {
  const key = await crypto.subtle.importKey('raw', secret as BufferSource, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: info as BufferSource }, key, length * 8));
}

/** Chiffrement de bout en bout du message (RFC 8291, aes128gcm) : le service de notification ne lit pas le texte. */
export async function encrypt(message: string, p256dh: string, auth: string): Promise<Uint8Array> {
  const theirs = unb64(p256dh);
  const pair = await crypto.subtle.generateKey(P256, true, ['deriveBits']) as CryptoKeyPair;
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const theirKey = await crypto.subtle.importKey('raw', theirs as BufferSource, P256, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirKey }, pair.privateKey, 256));
  const ikm = await hkdf(unb64(auth), shared, join(utf8('WebPush: info\0'), theirs, ours), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, utf8('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, utf8('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek as BufferSource, 'AES-GCM', false, ['encrypt']);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce as BufferSource }, key, join(utf8(message), new Uint8Array([2])) as BufferSource));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, body);
}

/** Signature qui prouve au service de notification que l'envoi vient bien de cette appli (RFC 8292). */
export async function vapid(endpoint: string, publicKey: string, privateJwk: string, now = Date.now()): Promise<string> {
  const part = (o: unknown) => b64(utf8(JSON.stringify(o)));
  const head = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: 'https://github.com/7lifelonglearner/IMG-HUB' })}`;
  const key = await crypto.subtle.importKey('jwk', JSON.parse(privateJwk), SIGN, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(head) as BufferSource));
  return `vapid t=${head}.${b64(sig)}, k=${publicKey}`;
}

export async function newKeys() {
  const pair = await crypto.subtle.generateKey(SIGN, true, ['sign', 'verify']) as CryptoKeyPair;
  return {
    publicKey: b64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))),
    privateJwk: JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey)),
  };
}

interface Env { url: string; key: string; fetch?: typeof fetch }
interface Target { endpoint: string; p256dh: string; auth: string; title: string; body: string; url: string; tag: string }

export async function run({ url, key, fetch: go = fetch }: Env) {
  const rpc = async (name: string, args: object = {}) => {
    const r = await fetch(`${url}/rest/v1/rpc/${name}`, {
      method: 'POST', body: JSON.stringify(args),
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    });
    if (!r.ok) throw new Error(`${name} : ${r.status} ${await r.text()}`);
    return r.status === 204 ? null : r.json();
  };
  let [keys] = await rpc('push_setup', { p_public: null, p_private: null });
  if (!keys.push_public) {
    const k = await newKeys();
    [keys] = await rpc('push_setup', { p_public: k.publicKey, p_private: k.privateJwk });
  }
  const targets = await rpc('push_claim') as Target[];
  let sent = 0;
  const one = async (t: Target) => {
    try {
      const r = await go(t.endpoint, {
        method: 'POST',
        headers: {
          Authorization: await vapid(t.endpoint, keys.push_public, keys.push_private),
          'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'normal',
        },
        body: await encrypt(JSON.stringify({ title: t.title, body: t.body, url: t.url, tag: t.tag }), t.p256dh, t.auth) as BodyInit,
      });
      await r.body?.cancel();
      if (r.ok) sent++;
      // Appli désinstallée ou notifications coupées : l'abonnement n'existe plus
      else if (r.status === 404 || r.status === 410) await rpc('push_drop', { p_endpoint: t.endpoint });
      else console.error('Refus du service de notification', r.status);
    } catch (e) {
      console.error((e as Error).message);
    }
  };
  for (let i = 0; i < targets.length; i += 20) await Promise.all(targets.slice(i, i + 20).map(one));
  return { prevenus: sent };
}

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void } | undefined;
if (typeof Deno !== 'undefined') {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Content-Type': 'application/json' };
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? Object.values(JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}'))[0] as string;
  Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
    try {
      return new Response(JSON.stringify(await run({ url: Deno!.env.get('SUPABASE_URL')!, key })), { headers: cors });
    } catch (e) {
      console.error((e as Error).message);
      return new Response('{"erreur":true}', { status: 500, headers: cors });
    }
  });
}
