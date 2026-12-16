# IMG-HUB

Une web app pour prendre des photos et les classer dans une seule application.
Votre partenaire pour organiser votre apprentissage, Incha'Allah.

Chaque classe a ses matières (des cahiers), chaque matière a ses salons (un cours, un TD, une correction), et chaque salon garde les photos du tableau, rangées par séance.

## Ce que fait la V1

- **Classe privée** : on entre avec un code ou un QR donné par un délégué.
- **Salons libres** : tout le monde peut en créer, avec le nom, le type, le prof et la date de son choix. Les noms trop proches d'un salon existant sont signalés.
- **Photo, rafale ou galerie** : les photos sont allégées à environ 300 Ko, les photos d'iPhone (HEIC) sont converties, et les anciennes gardent leur date.
- **Sans réseau** : tout est gardé sur le téléphone et part quand on rouvre l'appli avec du réseau.
- **Consultation** : plein écran avec zoom, favoris, recherche, export PDF.
- **Corbeille de 30 jours**, droits membre et délégué, mot de passe oublié géré par un délégué.
- **Copie dans Google Drive** (facultative), rangée en dossiers.

## Ce qu'ajoute la V2

- **Emploi du temps** : pendant un cours, sa matière est proposée dès la prise de photo.
- **Redressement du tableau** : bords trouvés automatiquement, coins ajustables, reflets atténués. Les photos floues sont signalées.
- **Ce que j'ai raté** : les photos pas encore vues, ou tout ce qui a été pris depuis une absence.
- **Entraide** : commentaires, « je n'arrive pas à lire », « il manque une photo », signalement aux délégués.
- **Hors connexion** : un salon entier téléchargé sur le téléphone.
- **Notifications** réglables par matière (facultatives).

## Ce qu'ajoutent les vidéos

- **Vidéo de 3 minutes au plus**, filmée dans l'appli ou choisie dans la galerie, pour une explication au tableau.
- **Taille maîtrisée** : 720p, environ 6,5 Mo par minute. Une vidéo plus lourde que 25 Mo, ou une vidéo d'iPhone en HEVC (illisible sur Android), est convertie sur le téléphone avant l'envoi.
- **Lecture en flux** dans le salon, jamais téléchargée entière pour le hors connexion. Pas de vidéo dans les PDF ; on peut l'enregistrer depuis la visionneuse.
- **Copie Drive** : les vidéos sont copiées comme les photos.

## Mettre en ligne

Suivre [docs/MISE-EN-LIGNE.md](docs/MISE-EN-LIGNE.md). Tant que Supabase n'est pas branché, l'appli tourne en **mode essai** avec une classe fictive.

Le plan complet et la suite prévue sont dans [docs/PLAN.md](docs/PLAN.md).

## Pour développer

```sh
npm install
npm run dev            # mode essai sur http://localhost:5173
npm test               # tests rapides

npx supabase start     # vrai serveur en local (demande Docker)
npm run test:droits    # droits et script Drive
npx playwright install
npm run test:parcours  # parcours complets, Android et iPhone
```

| Dossier | Contenu |
|---|---|
| `src/screens` | Un fichier par écran |
| `src/lib` | File d'envoi, images, PDF, cache des photos |
| `src/backend` | `supabase.ts` (réel) et `demo.ts` (mode essai), même interface |
| `supabase/migrations` | La base : tables et règles d'accès |
| `supabase/functions` | L'envoi des notifications |
| `drive` | Le script Google et son guide |

**Ce dépôt est public** : ni photo de classe, ni mot de passe, ni clé secrète ici. L'adresse du projet et la clé « publishable » de Supabase, elles, sont faites pour être publiques : ce sont les règles de la base qui protègent les photos.
