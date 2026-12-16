# Mettre IMG-HUB en ligne

Compte une demi-heure, sur PC. Aucune carte bancaire n'est demandée.

## 1. Créer la base sur Supabase

1. Sur [supabase.com](https://supabase.com), crée un compte puis un projet **img-hub**. Région conseillée : Europe de l'Ouest (Paris), la plus proche du Sénégal. Garde le mot de passe de la base de côté.
2. Ouvre **SQL Editor**, colle tout le fichier [`supabase/migrations/20261216130000_v1.sql`](../supabase/migrations/20261216130000_v1.sql), puis **Run**. Le message attendu est « Success. No rows returned ». Recommence ensuite avec [`20261216160000_v2.sql`](../supabase/migrations/20261216160000_v2.sql), puis [`20261216190000_v3_videos.sql`](../supabase/migrations/20261216190000_v3_videos.sql), **dans cet ordre**.
3. Va dans **Authentication > Sign In / Providers > Email** :
   - désactive **Confirm email** (les étudiants ont un pseudo, pas d'e-mail, donc rien à confirmer) ;
   - mets la longueur minimale du mot de passe à **8**.
4. Va dans **Authentication > Rate Limits** et passe la limite d'inscriptions et de connexions de 30 à **150** par 5 minutes. Elle est comptée par connexion Internet : toute la classe sur le même Wi-Fi compte pour une seule personne.

## 2. Donner l'adresse à l'appli

1. Dans Supabase, clique sur **Connect** en haut du projet. Copie l'**adresse du projet** (`https://….supabase.co`) et la clé **publishable** (`sb_publishable_…`).
2. Sur GitHub, ouvre `imghub.config.json`, clique sur le crayon et colle les deux valeurs :

   ```json
   {
     "supabaseUrl": "https://xxxx.supabase.co",
     "supabaseKey": "sb_publishable_xxxx",
     "scriptDrive": "",
     "connexionGoogle": false
   }
   ```

   **Ne colle jamais la clé `sb_secret_…` ici.** L'appli n'en a pas besoin.

## 3. Publier sur GitHub Pages

1. Dans le dépôt : **Settings > Pages > Source : GitHub Actions**.
2. Onglet **Actions > Vérifier et publier > Run workflow**, sur la branche `main`. Deux minutes plus tard, l'appli est sur `https://7lifelonglearner.github.io/IMG-HUB/`.

Ensuite, chaque changement sur `main` se publie tout seul.

## 4. Créer la classe tout de suite

1. Ouvre l'appli, crée ton compte, puis **Créer une nouvelle classe**. Le premier à le faire devient délégué.
2. La création de classe se ferme alors automatiquement, pour que des inconnus ne remplissent pas ton stockage.
3. Page **Classe** : envoie l'invitation, puis nomme un **deuxième délégué**.

Pour ouvrir l'appli à d'autres classes, dans SQL Editor :

```sql
update private.settings set open_classes = true;
```

## 5. Brancher le Google Drive

Suis [drive/LISEZMOI.md](../drive/LISEZMOI.md). Fais-le avant d'atteindre 1 Go de photos. Le script évite aussi la mise en pause du projet : Supabase endort les projets gratuits après une semaine sans activité.

## 6. Activer les notifications (facultatif)

1. Dans Supabase : **Edge Functions > Deploy a new function > Via Editor**. Nom : `notifier`, exactement.
2. Remplace le code proposé par celui de [`supabase/functions/notifier/index.ts`](../supabase/functions/notifier/index.ts), puis déploie.
3. Dans les réglages de la fonction, désactive **Verify JWT**. C'est sans risque : la fonction ne reçoit aucun contenu, elle envoie seulement ce que la base a déjà préparé.
4. Dans l'appli : **Classe > Notifications > Activer sur cet appareil**. La première activation crée les clés toute seule.

Sur iPhone, il faut iOS 16.4 ou plus et l'appli ajoutée à l'écran d'accueil.

## 7. Remplir l'emploi du temps

Page **Classe > Emploi du temps**, une seule fois. Pendant un cours, l'appli propose alors sa matière dès la prise de photo.

## À dire à la classe

- **iPhone** : ouvrir le lien dans Safari, **Partager > Sur l'écran d'accueil**, puis se connecter depuis l'icône. L'appli installée ne partage pas la connexion de Safari.
- **Android** : ouvrir dans Chrome, puis **Installer**. IMG-HUB apparaît ensuite dans le menu « Partager » de WhatsApp.

## En cas de souci

| Ce qui se passe | Quoi faire |
|---|---|
| « Réglage Supabase à corriger : désactive Confirm email » | Étape 1.3. Supprime ensuite le compte dans Authentication > Users et recommence. |
| « Trop de demandes depuis ce réseau » | Étape 1.4, ou passer en données mobiles. |
| « Le serveur ne répond pas » pour tout le monde | Le projet est peut-être en pause : tableau de bord Supabase, **Restore project**. |
| Page blanche, ou message « Réglage à corriger » | **Settings > Pages > Source** est resté sur « Deploy from a branch » : choisis **GitHub Actions**, puis relance « Vérifier et publier ». |
| « La base n'est pas à jour » | Le fichier `_v2.sql` n'a pas été collé (étape 1.2). |
| « La base n'accepte pas encore les vidéos » | Le fichier `_v3_videos.sql` n'a pas été collé (étape 1.2). Les photos marchent sans lui. |
| L'espace Supabase se remplit vite | Les vidéos pèsent environ 6,5 Mo par minute. Branche la copie Drive (section plus bas) : au-delà de 700 Mo, les anciens originaux partent dans le Drive. |
| La publication échoue à l'étape « publier » | Étape 3.1 oubliée. |
| Un étudiant a oublié son mot de passe | Page Classe, son nom, **Code de secours**. |
| Les délégués ont tous perdu leur accès | SQL Editor : `update public.memberships set role = 'delegue' where user_id = (select id from public.profiles where pseudo = 'ton.pseudo');` |

## Connexion Google (facultatif)

Elle demande un identifiant OAuth créé dans Google Cloud, à coller dans **Authentication > Sign In / Providers > Google**. Ajoute ensuite l'adresse de l'appli dans **Authentication > URL Configuration**, puis mets `"connexionGoogle": true`. Le bouton est prêt, mais cette connexion n'a pas été testée.
