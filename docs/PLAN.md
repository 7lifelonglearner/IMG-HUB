# Plan d'IMG-HUB

Plan validé le 16 décembre 2026.

**But :** publier une photo de tableau plus vite que sur WhatsApp, et la retrouver des mois après.

## Organisation

Classe > Matière > Salon > photos groupées par séance. Le salon porte un nom libre, un type (cours, TD, correction, TP, ancienne épreuve, autre), un prof et une date.

## Droits

| Action | Membre | Délégué |
|---|---|---|
| Publier, créer un salon | Oui | Oui |
| Modifier un salon | Les siens | Tous |
| Déplacer, dater, supprimer une photo | Les siennes | Toutes |
| Gérer les matières, archiver un salon | Non | Oui |
| Retirer un membre, changer le code, nommer un délégué | Non | Oui |

Ces droits sont appliqués par la base, pas par l'appli.

## Autorisations demandées

Caméra au premier usage, photos choisies à l'import, stockage local. Ni micro, ni position, ni contacts. Par défaut, l'appli ouvre l'appareil photo du téléphone : la caméra intégrée aux web apps installées a des bugs connus sur iPhone. Elle sert seulement au mode rafale.

## Stockage

- **Supabase** (gratuit : 1 Go de fichiers) : comptes, droits, miniatures et photos récentes.
- **Google Drive d'un membre** : copie rangée de toutes les photos, et seul exemplaire des plus anciennes quand Supabase se remplit.
- Passer un jour à un autre stockage revient à changer `upload`, `download` et `purge` dans `src/backend/supabase.ts`.

## Étapes

1. **V1, faite :** classe, matières, salons, photo et import, envoi différé, galerie, favoris, recherche, droits, corbeille, PDF, copie Drive.
2. **V2, faite :** matière proposée selon l'emploi du temps, redressement du tableau et contraste, alerte photo floue, « ce que j'ai raté », commentaires, boutons « illisible » et « il manque une photo », signalement, notifications, téléchargement d'un salon entier pour le lire hors connexion.
3. **V3 :** doublons, fusion de salons, autres classes, recherche dans le texte des photos, export complet de fin d'année.

Hors périmètre : la messagerie (WhatsApp le fait déjà) et la publication sur les stores.
