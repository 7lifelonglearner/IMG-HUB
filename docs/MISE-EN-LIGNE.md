# Mettre IMG-HUB en ligne

Compte une demi-heure, sur PC. Aucune carte bancaire n'est demandée.

## 1. Créer la base sur Supabase

1. Sur [supabase.com](https://supabase.com), crée un compte puis un projet **img-hub**. Région conseillée : Europe de l'Ouest (Paris), la plus proche du Sénégal. Garde le mot de passe de la base de côté.
2. Ouvre **SQL Editor**, colle tout le fichier [`supabase/migrations/20261216130000_v1.sql`](../supabase/migrations/20261216130000_v1.sql), puis **Run**. Le message attendu est « Success. No rows returned ».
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

## À dire à la classe

- **iPhone** : ouvrir le lien dans Safari, **Partager > Sur l'écran d'accueil**, puis se connecter depuis l'icône. L'appli installée ne partage pas la connexion de Safari.
- **Android** : ouvrir dans Chrome, puis **Installer**. IMG-HUB apparaît ensuite dans le menu « Partager » de WhatsApp.

## En cas de souci

| Ce qui se passe | Quoi faire |
|---|---|
| « Réglage Supabase à corriger : désactive Confirm email » | Étape 1.3. Supprime ensuite le compte dans Authentication > Users et recommence. |
| « Trop de demandes depuis ce réseau » | Étape 1.4, ou passer en données mobiles. |
| « Le serveur ne répond pas » pour tout le monde | Le projet est peut-être en pause : tableau de bord Supabase, **Restore project**. |
| La publication échoue à l'étape « publier » | Étape 3.1 oubliée. |
| Un étudiant a oublié son mot de passe | Page Classe, son nom, **Code de secours**. |
| Les délégués ont tous perdu leur accès | SQL Editor : `update public.memberships set role = 'delegue' where user_id = (select id from public.profiles where pseudo = 'ton.pseudo');` |

## Connexion Google (facultatif)

Elle demande un identifiant OAuth créé dans Google Cloud, à coller dans **Authentication > Sign In / Providers > Google**. Ajoute ensuite l'adresse de l'appli dans **Authentication > URL Configuration**, puis mets `"connexionGoogle": true`. Le bouton est prêt, mais cette connexion n'a pas été testée.
