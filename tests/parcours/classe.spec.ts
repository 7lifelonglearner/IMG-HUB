import { expect, test, type Browser, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const DB = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const psql = (sql: string) => execFileSync('psql', [DB, '-tAc', sql], { encoding: 'utf8' }).trim();
const img = (n: string) => `tests/parcours/images/${n}`;

test.describe.configure({ mode: 'serial' });

let chef: Page, awa: Page;
const problems: string[] = [];

async function phone(browser: Browser, who: string) {
  const ctx = await browser.newContext({ acceptDownloads: true });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => problems.push(`${who} : ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_|access control|due to/i.test(m.text())) problems.push(`${who} : ${m.text()}`); });
  return p;
}
async function signUp(p: Page, name: string, pseudo: string) {
  await p.getByLabel('Prénom et nom').fill(name);
  await p.getByLabel('Pseudo').fill(pseudo);
  await p.getByRole('textbox', { name: 'Mot de passe' }).fill('motdepasse1');
  await p.getByRole('button', { name: 'Créer mon compte' }).click();
}
async function choose(p: Page, files: string[], button: RegExp | string = 'Galerie') {
  const wait = p.waitForEvent('filechooser');
  await p.getByRole('button', { name: button }).click();
  await (await wait).setFiles(files.map(img));
}
const toastOf = (p: Page, text: string | RegExp) => p.getByRole('status').filter({ hasText: text }).first();

test.beforeAll(async ({ browser }) => {
  psql("delete from public.photos; delete from public.rooms; delete from public.subjects; delete from public.classes; delete from auth.users; update private.settings set open_classes = false; truncate private.drive_deletions");
  [chef, awa] = [await phone(browser, 'chef'), await phone(browser, 'awa')];
});
test.afterAll(() => expect(problems).toEqual([]));

test('le premier inscrit crée la classe et devient délégué', async () => {
  await chef.goto('/');
  await chef.getByRole('button', { name: 'Créer un compte' }).click();
  await signUp(chef, 'Ahmad', 'Ahmad D');
  await chef.getByRole('button', { name: 'Créer une nouvelle classe' }).click();
  await chef.getByLabel('Nom de la classe').fill('L3 Génie civil');
  await chef.getByLabel('Établissement').fill('UFR SI, Thiès');
  await chef.getByRole('checkbox', { name: 'Informatique' }).uncheck();
  await chef.getByRole('button', { name: 'Créer la classe' }).click();
  await expect(chef.getByRole('heading', { name: 'L3 Génie civil' })).toBeVisible();
  await expect(chef.getByRole('link', { name: /Mécanique des sols/ })).toBeVisible();
  await expect(chef.getByRole('link', { name: /Informatique/ })).toHaveCount(0);
});

test('une étudiante rejoint par le lien d’invitation', async () => {
  const code = psql('select code from public.classes');
  await awa.goto(`/#/rejoindre/${code}`);
  await expect(awa.getByText('Tu es invité dans la classe L3 Génie civil')).toBeVisible();
  await signUp(awa, 'Awa Ndiaye', 'awa');
  await expect(awa.getByLabel('Code d’invitation')).toHaveValue(code);
  await awa.getByRole('button', { name: 'Rejoindre', exact: true }).click();
  await expect(awa.getByRole('heading', { name: 'L3 Génie civil' })).toBeVisible();
});

test('photographier, créer le salon au passage, publier', async () => {
  await choose(chef, ['telephone.jpg'], 'Photographier');
  await expect(chef.getByRole('button', { name: 'Photo 1, voir et corriger' })).toBeVisible();
  await choose(chef, ['poutre-2.jpg'], 'Photo suivante');
  await expect(chef.getByRole('button', { name: 'Photo 2, voir et corriger' })).toBeVisible();
  await chef.getByRole('button', { name: 'Choisir le salon' }).click();
  await chef.getByRole('button', { name: 'Nouveau salon en Théorie des poutres' }).click();
  await chef.getByLabel('Nom du salon').fill('TD 2 poutres');
  await chef.getByRole('button', { name: 'TD', exact: true }).click();
  await chef.getByRole('button', { name: 'Créer le salon' }).click();
  await chef.getByRole('button', { name: 'Publier 2 photos' }).click();
  await expect(toastOf(chef, '2 photos publiées dans « TD 2 poutres »')).toBeVisible();
  await expect(chef.getByRole('link', { name: 'Photo 2 sur 2, de Toi' })).toBeVisible();
  const [w, h, bytes] = psql("select width, height, bytes from public.photos order by position limit 1").split('|').map(Number);
  // 12 Mpx couchée, redressée d'après l'EXIF puis allégée
  expect([w, h].join()).toBe('2048,1536');
  expect(bytes).toBeLessThan(400_000);
});

test('l’autre étudiante voit la photo, l’ouvre, change et zoome', async () => {
  await awa.reload();
  await awa.getByRole('link', { name: /TD 2 poutres/ }).first().click();
  await awa.getByRole('link', { name: 'Photo 1 sur 2, de Ahmad' }).click();
  const full = awa.getByRole('dialog');
  await expect(full.getByRole('img', { name: /Photo 1 sur 2, de Ahmad/ })).toBeVisible();
  const box = (await full.boundingBox())!;
  const y = box.height / 2;
  await awa.mouse.move(300, y);
  await awa.mouse.down();
  await awa.mouse.move(60, y, { steps: 6 });
  await awa.mouse.up();
  await expect(full.getByText('2 sur 2')).toBeVisible();
  await awa.waitForTimeout(400);
  await awa.mouse.dblclick(120, y);
  await expect.poll(() => full.locator('[data-slide="0"]').evaluate((e) => (e as HTMLElement).style.getPropertyValue('--zoom'))).toContain('scale(2.5)');
  await awa.mouse.dblclick(120, y);
  await full.getByRole('button', { name: 'Ajouter aux favoris' }).click();
  await expect(full.getByRole('button', { name: 'Retirer des favoris' })).toBeVisible();
  // Pas à elle : ni déplacer ni supprimer
  await full.getByRole('button', { name: 'Autres actions sur la photo' }).click();
  await expect(awa.getByRole('button', { name: 'Signaler aux délégués' })).toBeVisible();
  await expect(awa.getByRole('button', { name: 'Supprimer la photo' })).toHaveCount(0);
  await awa.getByRole('dialog', { name: 'Photo 2', exact: true }).getByRole('button', { name: 'Fermer' }).click();
  await awa.goBack();
  await expect(awa.getByRole('heading', { name: 'TD 2 poutres' })).toBeVisible();
  await awa.goto('/#/favoris');
  await expect(awa.getByRole('link', { name: 'Photo de TD 2 poutres' })).toBeVisible();
});

test('export PDF du salon', async () => {
  await awa.goto(`/#/salon/${psql('select id from public.rooms limit 1')}`);
  await awa.getByRole('button', { name: 'Exporter en PDF' }).click();
  await awa.getByRole('button', { name: 'Préparer le PDF' }).click();
  await expect(awa.getByText(/PDF prêt/)).toBeVisible();
  const wait = awa.waitForEvent('download');
  await awa.getByRole('button', { name: 'Télécharger' }).click();
  const d = await wait;
  expect(d.suggestedFilename()).toBe('Théorie des poutres TD 2 poutres.pdf');
  const f = readFileSync(await d.path());
  expect(f.subarray(0, 8).toString()).toBe('%PDF-1.4');
  expect(f.length).toBeGreaterThan(200_000);
});

test('nom de salon proche d’un autre : proposé avant le doublon', async () => {
  await awa.goto('/');
  await awa.getByRole('link', { name: /Théorie des poutres/ }).last().click();
  await awa.getByRole('button', { name: 'Nouveau salon' }).click();
  await awa.getByLabel('Nom du salon').fill('TD2 poutre');
  await expect(awa.getByText('Ce salon existe peut-être déjà.')).toBeVisible();
  await awa.getByRole('button', { name: 'TD 2 poutres' }).click();
  await expect(awa.getByRole('heading', { name: 'TD 2 poutres' })).toBeVisible();
});

test('sans réseau : salon créé, photos publiées, appli rouverte, puis tout part @chrome', async ({ browserName }) => {
  await awa.goto('/');
  await awa.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await expect(awa.getByRole('link', { name: /Topographie/ })).toBeVisible();
  await awa.context().setOffline(true);
  await expect(awa.getByText('Hors réseau.')).toBeVisible();
  await choose(awa, ['sols-1.jpg'], 'Photographier');
  await choose(awa, ['poutre-1.jpg']);
  await expect(awa.getByRole('button', { name: /voir et corriger/ })).toHaveCount(2);
  await awa.getByRole('button', { name: 'Choisir le salon' }).click();
  await awa.getByRole('button', { name: 'Nouveau salon en Topographie' }).click();
  await awa.getByLabel('Nom du salon').fill('Nivellement');
  await awa.getByRole('button', { name: 'Créer le salon' }).click();
  await awa.getByRole('button', { name: 'Publier 2 photos' }).click();
  await expect(toastOf(awa, '2 photos partiront')).toBeVisible();
  await expect(awa.getByRole('link', { name: 'Photo en attente d’envoi' })).toHaveCount(2);
  // Fermeture et réouverture complètes, toujours sans réseau
  await awa.goto('about:blank');
  await awa.goto('/');
  await expect(awa.getByText('En attente de réseau : 3 éléments')).toBeVisible();
  // Un salon déjà ouvert reste lisible
  await awa.getByRole('link', { name: /TD 2 poutres/ }).first().click();
  await awa.getByRole('link', { name: 'Photo 2 sur 2, de Ahmad' }).click();
  await expect(awa.getByRole('dialog').getByRole('img', { name: /Photo 2 sur 2/ })).toBeVisible();
  await awa.goBack();
  expect(psql("select count(*) from public.rooms where name = 'Nivellement'")).toBe('0');
  await awa.context().setOffline(false);
  await expect.poll(() => psql("select count(*) from public.photos p join public.rooms r on r.id = p.room_id where r.name = 'Nivellement'"), { timeout: 30_000 }).toBe('2');
  await expect(awa.getByText('En attente de réseau')).toHaveCount(0);
  expect(browserName).toBe('chromium');
});

test('photo d’iPhone (HEIC), date d’origine gardée, fichier illisible ignoré', async () => {
  await chef.goto('/#/photographier');
  await choose(chef, ['iphone.heic', 'faux.jpg', 'telephone.jpg']);
  await expect(toastOf(chef, 'Ce fichier n’est pas une image lisible.')).toBeVisible({ timeout: 30_000 });
  await expect(chef.getByRole('button', { name: /voir et corriger/ })).toHaveCount(2);
  await expect(chef.getByText('2 dates différentes')).toBeVisible();
  // Tourner, réordonner, retirer puis annuler
  await chef.getByRole('button', { name: 'Photo 1, voir et corriger' }).click();
  await chef.getByRole('button', { name: 'Tourner' }).click();
  await expect.poll(() => chef.getByRole('img', { name: 'Aperçu de la photo' }).evaluate((i: HTMLImageElement) => i.naturalHeight > i.naturalWidth)).toBe(true);
  await chef.getByRole('button', { name: 'Reculer' }).click();
  await expect(chef.getByRole('heading', { name: 'Photo 2 sur 2' })).toBeVisible();
  await chef.getByRole('button', { name: 'Retirer' }).click();
  await expect(chef.getByRole('button', { name: /voir et corriger/ })).toHaveCount(1);
  await chef.getByRole('button', { name: 'Annuler' }).click();
  await expect(chef.getByRole('button', { name: /voir et corriger/ })).toHaveCount(2);
  await chef.getByRole('button', { name: /Publier 2 photos/ }).click();
  await expect(chef.getByRole('region', { name: /3 novembre/ })).toBeVisible();
});

test('sélection : déplacer, supprimer, annuler, corbeille', async () => {
  await chef.getByRole('button', { name: 'Autres actions sur le salon' }).click();
  await chef.getByRole('button', { name: 'Choisir des photos' }).click();
  await chef.getByRole('button', { name: /Photo 1 sur 4/ }).click();
  await chef.getByRole('toolbar').getByRole('button', { name: 'Déplacer' }).click();
  await chef.getByRole('button', { name: 'Nouveau salon en Anglais' }).click();
  await chef.getByLabel('Nom du salon').fill('Vocabulaire');
  await chef.getByRole('button', { name: 'Créer le salon' }).click();
  await expect(toastOf(chef, /1 photo déplacée/)).toBeVisible();
  await expect(chef.getByRole('link', { name: /Photo 1 sur 3/ })).toBeVisible();

  await chef.getByRole('link', { name: /Photo 3 sur 3/ }).click();
  await chef.getByRole('button', { name: 'Autres actions sur la photo' }).click();
  await chef.getByRole('button', { name: 'Supprimer la photo' }).click();
  await chef.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(chef.getByRole('dialog').getByText('2 sur 2')).toBeVisible();
  await chef.getByRole('button', { name: 'Fermer' }).click();
  await chef.goto('/#/corbeille');
  await chef.getByRole('button', { name: 'Remettre' }).click();
  await expect(chef.getByText('La corbeille est vide')).toBeVisible();
  expect(psql('select count(*) from public.photos where deleted_at is not null')).toBe('0');
});

test('photo ancienne : l’original est relu dans le Drive', async ({ browser }) => {
  // Sans service worker : avec Safari, Playwright ne peut pas imiter les réponses quand il est actif
  const ctx = await browser.newContext({ storageState: await awa.context().storageState(), serviceWorkers: 'block' });
  const p = await ctx.newPage();
  const [id, room] = psql("select p.id, p.room_id from public.photos p join public.rooms r on r.id = p.room_id where r.name = 'Vocabulaire'").split('|');
  let asked: { photo: string; jeton: string } | undefined;
  // Supabase n'a plus que la miniature
  await p.route(`**/storage/v1/object/photos/**/${id}.jpg`, (r) => r.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"statusCode":"404","error":"not_found","message":"Object not found"}' }));
  await p.route('https://script.google.com/**', (r) => {
    asked = r.request().postDataJSON();
    return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ok: true, image: readFileSync(img('sols-1.jpg')).toString('base64') }) });
  });
  await p.goto(`/#/salon/${room}/${id}`);
  const full = p.getByRole('dialog').getByRole('img', { name: /Photo 1 sur 1/ });
  await expect.poll(() => full.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1200);
  expect(asked!.photo).toBe(id);
  expect(asked!.jeton.split('.')).toHaveLength(3);
  await ctx.close();
});

test('photo refusée (salon archivé entre-temps) : prévenue et rangée ailleurs', async () => {
  const room = psql("select id from public.rooms where name = 'TD 2 poutres'");
  await awa.goto(`/#/salon/${room}`);
  await expect(awa.getByRole('heading', { name: 'TD 2 poutres' })).toBeVisible();
  await choose(awa, ['sols-1.jpg'], 'Photographier');
  await expect(awa.getByRole('button', { name: 'Publier 1 photo' })).toBeVisible();
  psql(`update public.rooms set archived_at = now() where id = '${room}'`);
  await awa.getByRole('button', { name: 'Publier 1 photo' }).click();
  await awa.getByRole('link', { name: /1 envoi refusé/ }).click();
  await expect(awa.getByText(/ce salon est archivé/)).toBeVisible();
  await awa.getByRole('button', { name: /Choisir un autre salon/ }).click();
  await awa.getByRole('button', { name: /Vocabulaire/ }).click();
  await expect(awa.getByText('Tout est envoyé')).toBeVisible();
  expect(psql("select count(*) from public.photos p join public.rooms r on r.id = p.room_id where r.name = 'Vocabulaire'")).toBe('2');
  psql(`update public.rooms set archived_at = null where id = '${room}'`);
});

test('mot de passe oublié avec le code du délégué', async () => {
  await chef.goto('/#/classe');
  await chef.getByRole('button', { name: /Awa Ndiaye/ }).click();
  await chef.getByRole('button', { name: /Code de secours/ }).click();
  const code = await chef.getByRole('dialog').locator('.code').innerText();
  await awa.goto('/#/classe');
  await awa.getByRole('button', { name: 'Se déconnecter' }).click();
  await awa.getByRole('button', { name: 'Mot de passe oublié' }).click();
  await awa.getByLabel('Pseudo').fill('awa');
  await awa.getByLabel('Code de secours').fill(code);
  await awa.getByRole('textbox', { name: 'Nouveau mot de passe' }).fill('nouveaumdp1');
  await awa.getByRole('button', { name: 'Changer le mot de passe' }).click();
  await expect(awa.getByRole('heading', { name: 'L3 Génie civil' })).toBeVisible();
});

test('gestion : deuxième délégué, matière, exclusion', async () => {
  await chef.getByRole('button', { name: 'Fermer' }).click();
  await expect(chef.getByText('Un seul délégué')).toBeVisible();
  await chef.getByRole('button', { name: /Awa Ndiaye/ }).click();
  await chef.getByRole('button', { name: 'Nommer délégué' }).click();
  await expect(chef.getByText('Un seul délégué')).toHaveCount(0);
  await chef.goto('/#/matieres');
  await chef.getByRole('button', { name: 'Ajouter' }).click();
  await chef.getByLabel('Nom').fill('Meca des sols');
  await expect(chef.getByText(/« Mécanique des sols » existe déjà/)).toBeVisible();
  await chef.getByLabel('Nom').fill('Béton armé');
  await chef.getByRole('button', { name: 'Rose' }).click();
  await chef.getByRole('button', { name: 'Ajouter la matière' }).click();
  await expect(chef.getByRole('button', { name: /^Béton armé/ })).toBeVisible();
  await chef.getByRole('button', { name: 'Monter Béton armé' }).click();
  await expect.poll(() => psql("select string_agg(name, ',' order by position) from public.subjects")).toMatch(/Béton armé,Anglais$/);
  await chef.goto('/#/classe');
  await chef.getByRole('button', { name: /Awa Ndiaye/ }).click();
  await chef.getByRole('button', { name: 'Retirer de la classe' }).click();
  await chef.getByRole('dialog', { name: 'Retirer Awa Ndiaye ?' }).getByRole('button', { name: 'Retirer de la classe' }).click();
  await expect(chef.getByText('1 personne retirée')).toBeVisible();
  await awa.reload();
  await expect(awa.getByRole('heading', { name: 'Rejoindre ta classe' })).toBeVisible();
});

test('rafale, caméra refusée, et partage depuis WhatsApp @chrome', async ({ baseURL }) => {
  await chef.goto('/#/photographier');
  await chef.getByRole('button', { name: 'Rafale' }).click();
  await expect.poll(() => chef.locator('video').evaluate((v: HTMLVideoElement) => v.videoWidth)).toBeGreaterThan(0);
  for (let i = 0; i < 3; i++) await chef.getByRole('button', { name: 'Prendre la photo' }).click();
  await chef.getByRole('button', { name: 'Terminer (3 photos)' }).click();
  await expect(chef.getByRole('button', { name: /voir et corriger/ })).toHaveCount(3);
  await chef.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('', 'NotAllowedError'));
  });
  await chef.getByRole('button', { name: 'Rafale' }).click();
  await expect(chef.getByText('La caméra est bloquée pour IMG-HUB.')).toBeVisible();
  await chef.getByRole('button', { name: 'Fermer' }).click();
  // Ce que fait Android quand on choisit IMG-HUB dans « Partager »
  const bytes = [...readFileSync(img('sols-1.jpg'))];
  await chef.evaluate(async ({ bytes, baseURL }) => {
    const f = document.createElement('form');
    f.method = 'post'; f.enctype = 'multipart/form-data'; f.action = `${baseURL}/partage`;
    const i = document.createElement('input');
    i.type = 'file'; i.name = 'photos';
    const t = new DataTransfer();
    t.items.add(new File([new Uint8Array(bytes)], 'whatsapp.jpg', { type: 'image/jpeg' }));
    i.files = t.files;
    f.append(i);
    document.body.append(f);
    f.submit();
  }, { bytes, baseURL });
  await expect(chef.getByRole('button', { name: /voir et corriger/ })).toHaveCount(4);
});
