# Copier les photos dans Google Drive

À faire avec le compte Google qui prête son espace. Compte un quart d'heure.

**Ce que ça donne :** un dossier `IMG-HUB / L3 Génie civil / Mécanique des sols / TD 2 / 2026-12-16 / 14h05m12 Awa Ndiaye.jpg`, mis à jour toutes les 15 minutes. Quand les originaux dépassent 700 Mo dans Supabase, les plus anciens n'y gardent que leur miniature, et l'appli va chercher l'original dans le Drive.

## 1. Un compte réservé au script

1. Ouvre IMG-HUB dans une fenêtre privée et crée un compte : nom **Copie Drive**, pseudo **drive**, et un mot de passe long que tu n'utilises nulle part ailleurs. N'entre dans aucune classe.
2. Dans Supabase, **SQL Editor** :

   ```sql
   update private.settings set drive_account = (select id from public.profiles where pseudo = 'drive');
   ```

Ce compte peut lire les photos, noter ses copies et retirer un original déjà copié. Rien d'autre.

## 2. Le script

1. Sur [script.google.com](https://script.google.com), **Nouveau projet**, nommé `IMG-HUB Drive`.
2. Remplace tout le contenu par celui de [`Code.gs`](Code.gs), puis enregistre.
3. **Paramètres du projet** (roue dentée) > **Propriétés du script**, ajoute :

   | Propriété | Valeur |
   |---|---|
   | `SUPABASE_URL` | `https://xxxx.supabase.co` |
   | `SUPABASE_PUBLIQUE` | `sb_publishable_xxxx` |
   | `DRIVE_PSEUDO` | `drive` |
   | `DRIVE_MOT_DE_PASSE` | le mot de passe de l'étape 1 |

4. Retourne dans l'éditeur, choisis la fonction **installer**, puis **Exécuter**. Google affiche « Google n'a pas validé cette application » : c'est ton propre script, donc **Paramètres avancés > Accéder à IMG-HUB Drive**, puis autorise.
5. Le journal doit finir par « Installé ». Vérifie que le dossier `IMG-HUB` est apparu dans ton Drive.

## 3. Laisser l'appli relire les anciennes photos

1. **Déployer > Nouveau déploiement > Application Web**.
2. **Exécuter en tant que : moi**. **Qui a accès : Tout le monde**.
3. Copie l'adresse qui finit par `/exec`. Ouverte dans un navigateur, elle doit répondre « Script IMG-HUB en ligne ».
4. Colle-la dans `imghub.config.json`, à `"scriptDrive"`.

« Tout le monde » concerne l'adresse, pas les photos : le script demande à Supabase si la personne est membre de la classe avant de renvoyer quoi que ce soit. Tes autres fichiers ne sont jamais accessibles par cette adresse.

**Fais l'étape 3 avant d'atteindre 700 Mo.** Sans elle, les anciennes photos s'afficheraient seulement en miniature.

## À savoir

- **Ne supprime pas de photos directement dans le Drive** : pour les anciennes, c'est le seul exemplaire. Passe par l'appli.
- Une photo effacée pour de bon dans l'appli part dans la corbeille du Drive, vidée par Google après 30 jours.
- Si tu modifies `Code.gs`, refais **Déployer > Gérer les déploiements > Modifier > Nouvelle version**.
- En cas d'échec, Google t'envoie un e-mail. Le détail est dans l'onglet **Exécutions**.
