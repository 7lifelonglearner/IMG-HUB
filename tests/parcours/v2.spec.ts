import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';

const psql = (sql: string) => execFileSync('psql', ['postgresql://postgres:postgres@127.0.0.1:54322/postgres', '-tAc', sql], { encoding: 'utf8' }).trim();
const img = (n: string) => `tests/parcours/images/${n}`;
test.describe.configure({ mode: 'serial' });

let chef: Page, awa: Page;
const problems: string[] = [];
async function gallery(p: Page, ...files: string[]) {
  const w = p.waitForEvent('filechooser');
  await p.getByRole('button', { name: 'Galerie' }).click();
  await (await w).setFiles(files.map(img));
}
const says = (p: Page, t: string | RegExp) => expect(p.getByRole('status').filter({ hasText: t }).first()).toBeVisible();

test.beforeAll(async ({ browser }) => {
  psql('delete from public.photos; delete from public.rooms; delete from public.subjects; delete from public.classes; delete from auth.users; update private.settings set open_classes = false, push_public = null, push_private = null');
  const open = async (name: string) => {
    const p = await (await browser.newContext()).newPage();
    p.on('pageerror', (e) => problems.push(`${name} : ${e.message}`));
    await p.goto('/');
    await p.getByRole('button', { name: 'Créer un compte' }).click();
    await p.getByLabel('Prénom et nom').fill(name);
    await p.getByLabel('Pseudo').fill(name.toLowerCase());
    await p.getByRole('textbox', { name: 'Mot de passe' }).fill('motdepasse1');
    await p.getByRole('button', { name: 'Créer mon compte' }).click();
    return p;
  };
  chef = await open('Ahmad');
  await chef.getByRole('button', { name: 'Créer une nouvelle classe' }).click();
  await chef.getByLabel('Nom de la classe').fill('L3 GC');
  await chef.getByRole('button', { name: 'Créer la classe' }).click();
  await expect(chef.getByRole('heading', { name: 'L3 GC' })).toBeVisible();
  awa = await open('Awa');
  await awa.getByLabel('Code d’invitation').fill(psql('select code from public.classes'));
  await awa.getByRole('button', { name: 'Rejoindre', exact: true }).click();
  await expect(awa.getByRole('heading', { name: 'L3 GC' })).toBeVisible();
});
test.afterAll(() => expect(problems).toEqual([]));

test('emploi du temps : le cours en ce moment est proposé à la prise de photo', async () => {
  await chef.goto('/#/emploi');
  const day = new Date().getDay() || 7;
  for (const clash of [false, true]) {
    await chef.getByRole('button', { name: 'Ajouter' }).click();
    await chef.getByLabel('Matière').selectOption('Topographie');
    await chef.getByLabel('Jour').selectOption(String(day));
    await chef.getByLabel('Début').fill('00:00');
    await chef.getByLabel('Fin').fill('23:59');
    await chef.getByRole('dialog').getByRole('button', { name: 'Ajouter' }).click();
    if (clash) await expect(chef.getByText(/chevauche Topographie/)).toBeVisible();
    else await expect(chef.getByText('En cours')).toBeVisible();
  }
  await chef.getByRole('button', { name: 'Fermer' }).click();
  await chef.goto('/#/photographier');
  await gallery(chef, 'poutre-1.jpg', 'sols-1.jpg');
  await expect(chef.getByText('Cours en ce moment : Topographie')).toBeVisible();
});

test('redresser et éclaircir, puis revenir à l’original', async () => {
  await chef.getByRole('button', { name: 'Photo 1, voir et corriger' }).click();
  const view = chef.getByRole('img', { name: 'Aperçu de la photo' });
  const ratio = () => view.evaluate((i: HTMLImageElement) => i.naturalWidth / i.naturalHeight);
  const before = await ratio();
  await chef.getByRole('button', { name: 'Redresser et éclaircir' }).click();
  const tool = chef.getByRole('dialog', { name: 'Redresser le tableau' });
  await expect(tool.getByText('Bords trouvés.')).toBeVisible();
  // déplacer un coin au doigt, puis au clavier
  const corner = tool.getByRole('button', { name: 'Coin bas droit' });
  const b = (await corner.boundingBox())!;
  await chef.mouse.move(b.x + 20, b.y + 20);
  await chef.mouse.down();
  await chef.mouse.move(b.x - 60, b.y - 10, { steps: 5 });
  await expect(tool.locator('.loupe')).toBeVisible();
  await chef.mouse.up();
  const moved = (await corner.boundingBox())!;
  expect(b.x - moved.x).toBeGreaterThan(60);
  await corner.press('ArrowLeft');
  await tool.getByRole('button', { name: 'Appliquer' }).click();
  await expect(tool).toHaveCount(0);
  await expect.poll(ratio).not.toBeCloseTo(before, 2);
  await chef.getByRole('button', { name: 'Modifier le redressement' }).click();
  await tool.getByRole('button', { name: 'Revenir à l’original' }).click();
  await expect.poll(ratio).toBeCloseTo(before, 2);
  await chef.getByRole('button', { name: 'Redresser et éclaircir' }).click();
  await expect(tool.getByText('Bords trouvés.')).toBeVisible();
  await tool.getByRole('button', { name: 'Appliquer' }).click();
  await expect(tool).toHaveCount(0);
  await chef.getByRole('button', { name: 'Fermer' }).click();
  await expect(chef.getByText('Floue ?')).toHaveCount(0);
  await gallery(chef, 'floue.jpg');
  await expect(chef.getByText('Floue ?')).toHaveCount(1);
});

test('salon du jour créé en deux gestes, puis repris tout seul', async () => {
  await chef.getByRole('button', { name: 'Créer le salon du jour' }).click();
  await expect(chef.getByLabel('Matière')).toHaveValue(psql("select id from public.subjects where name = 'Topographie'"));
  await chef.getByLabel('Nom du salon').fill('Nivellement');
  await chef.getByRole('button', { name: 'Créer le salon', exact: true }).click();
  await chef.getByRole('button', { name: 'Publier 3 photos' }).click();
  await expect(chef.getByRole('link', { name: /Photo 3 sur 3/ })).toBeVisible();
  await awa.goto('/#/photographier');
  await awa.reload();
  await gallery(awa, 'sols-1.jpg');
  await expect(awa.getByRole('button', { name: 'Publier 1 photo' })).toBeVisible();
  await expect(awa.getByRole('button', { name: /Ranger dans Nivellement/ })).toBeVisible();
  await awa.getByRole('button', { name: 'Publier 1 photo' }).click();
  await expect(awa.getByRole('link', { name: /sur 4/ })).toHaveCount(4);
});

test('ce que j’ai raté : compte, liste, tout vu, absence', async () => {
  await awa.goto('/#/');
  await awa.getByRole('link', { name: /3 nouvelles photos/ }).click();
  await expect(awa.getByRole('link', { name: /dans Nivellement/ })).toHaveCount(3);
  await awa.getByRole('button', { name: 'J’ai tout vu' }).click();
  await expect(awa.getByText('Tu es à jour')).toBeVisible();
  await awa.getByRole('button', { name: '7 derniers jours' }).click();
  await expect(awa.getByRole('link', { name: /dans Nivellement/ })).toHaveCount(4);
  await awa.goto('/#/');
  await expect(awa.getByRole('heading', { name: 'Cahiers' })).toBeVisible();
  await expect(awa.getByText(/nouvelles photos/)).toHaveCount(0);
});

test('commentaire, illisible, il manque une photo', async () => {
  const room = psql('select id from public.rooms'), p = psql(`select id from public.photos where author_id = (select id from public.profiles where pseudo = 'ahmad') order by position limit 1`);
  await awa.goto(`/#/salon/${room}`);
  await expect(awa.getByRole('heading', { name: 'Nivellement' })).toBeVisible();
  await awa.goto(`/#/salon/${room}/${p}`);
  await awa.getByRole('button', { name: 'Commentaires (0)' }).click();
  await awa.getByLabel('Ton commentaire').fill('Erreur de signe ligne 3');
  await awa.getByRole('button', { name: 'Publier' }).click();
  await expect(awa.getByText('Erreur de signe ligne 3')).toBeVisible();
  await awa.getByRole('button', { name: 'Je n’arrive pas à lire cette photo' }).click();
  await expect(awa.getByText('Tu as signalé que la photo est illisible.')).toBeVisible();
  await awa.getByRole('dialog', { name: 'Commentaires' }).getByRole('button', { name: 'Fermer' }).click();
  await awa.getByRole('button', { name: 'Commentaires (1)' }).waitFor();
  await awa.getByRole('button', { name: 'Autres actions sur la photo' }).click();
  await awa.getByRole('button', { name: 'Signaler aux délégués' }).click();
  await awa.getByRole('button', { name: 'On voit un visage' }).click();
  await says(awa, 'Signalement envoyé');
  await awa.getByRole('button', { name: 'Fermer' }).click();
  await awa.getByRole('button', { name: 'Autres actions sur le salon' }).click();
  await awa.getByRole('button', { name: 'Il manque une photo' }).click();
  await awa.getByLabel('Qu’est-ce qui manque ?').fill('la fin de l’exercice 3');
  await awa.getByRole('button', { name: 'Demander à la classe' }).click();
  await expect(awa.getByText('Tu cherches : la fin de l’exercice 3')).toBeVisible();

  await chef.goto('/#/');
  await chef.goto(`/#/salon/${room}`);
  await expect(chef.getByText('Awa cherche : la fin de l’exercice 3')).toBeVisible();
  await expect(chef.getByText('Illisible')).toBeVisible();
  await chef.getByRole('button', { name: 'C’est trouvé' }).click();
  await expect(chef.getByText(/Awa cherche/)).toHaveCount(0);
});

test('le délégué traite le signalement', async () => {
  await chef.goto('/#/classe');
  await chef.reload();
  await chef.getByRole('link', { name: '1 signalement à traiter' }).click();
  await expect(chef.getByText('On voit un visage')).toBeVisible();
  await chef.getByRole('button', { name: 'Supprimer la photo' }).click();
  await expect(chef.getByText('Aucun signalement à traiter')).toBeVisible();
  expect(psql('select count(*) from public.photos where deleted_at is not null')).toBe('1');
});

test('salon téléchargé : lisible sans réseau, même jamais ouvert @chrome', async () => {
  const room = psql('select id from public.rooms');
  await awa.goto(`/#/salon/${room}`);
  await awa.reload();
  await expect(awa.getByRole('link', { name: /sur 3/ })).toHaveCount(3);
  await awa.getByRole('button', { name: 'Autres actions sur le salon' }).click();
  await awa.getByRole('button', { name: 'Télécharger pour lire hors connexion' }).click();
  await expect(awa.getByText('Disponible hors connexion.', { exact: true })).toBeVisible();
  // la réserve ordinaire peut être vidée : le salon gardé doit tenir seul
  await awa.evaluate(() => caches.delete('img-hub-photos-v1'));
  await awa.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await awa.context().setOffline(true);
  await awa.goto('about:blank');
  await awa.goto(`/#/salon/${room}`);
  for (const n of [1, 2, 3]) {
    await awa.getByRole('link', { name: new RegExp(`Photo ${n} sur 3`) }).click();
    const full = awa.getByRole('dialog').getByRole('img', { name: new RegExp(`Photo ${n} sur 3`) });
    await expect.poll(() => full.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(900);
    await awa.getByRole('button', { name: 'Fermer' }).click();
  }
  await awa.context().setOffline(false);
});

test('notifications : pas installées, message clair', async () => {
  await awa.goto('/#/notifications');
  await expect(awa.getByText(/Activer sur cet appareil|Notifications impossibles ici|Tu as bloqué/)).toBeVisible();
});
