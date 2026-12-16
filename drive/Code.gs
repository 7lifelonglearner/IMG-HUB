/**
 * IMG-HUB, copie des photos dans Google Drive.
 *
 * À installer dans le compte Google qui prête son espace : voir LISEZMOI.md.
 * Toutes les 15 minutes, ce script :
 *   1. copie les nouvelles photos dans Drive : IMG-HUB / Classe / Matière / Salon / Date ;
 *   2. suit les changements faits dans l'appli (photo déplacée, effacée) ;
 *   3. quand Supabase approche de sa limite, n'y laisse que la miniature des plus
 *      anciennes. L'appli demande alors l'original à ce script (fonction doPost).
 * Son passage régulier évite aussi la mise en pause de Supabase pendant les vacances.
 *
 * Le script se connecte avec un compte IMG-HUB qui lui est réservé. Ce compte ne
 * peut que lire les photos, noter ses copies et retirer un original déjà copié.
 * Son mot de passe se range dans Paramètres du projet > Propriétés du script,
 * jamais dans ce fichier : le dépôt GitHub est public.
 */

var RACINE = 'IMG-HUB';
var PLAFOND_OCTETS = 700 * 1000 * 1000; // l'offre gratuite de Supabase s'arrête à 1 Go
var DUREE_MAX_MS = 4.5 * 60 * 1000;     // Google coupe un script au bout de 6 minutes
var FUSEAU = 'Africa/Dakar';

/** À lancer une seule fois, à la main. Vérifie les clés, puis programme la copie. */
function installer() {
  connecter_();
  supabase_('POST', '/rest/v1/rpc/drive_tasks', { p_limit: 1, p_max_bytes: PLAFOND_OCTETS });
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'copier') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('copier').timeBased().everyMinutes(15).create();
  deconnecter_();
  copier();
  console.log('Installé. Les photos arrivent dans le dossier « ' + RACINE + ' » de ton Drive.');
}

function copier() {
  var verrou = LockService.getScriptLock();
  if (!verrou.tryLock(1000)) return; // le passage précédent n'est pas fini
  var debut = Date.now();
  var echecs = {}, messages = [], faits = 0;
  try {
    connecter_();
    while (Date.now() - debut < DUREE_MAX_MS) {
      var taches = supabase_('POST', '/rest/v1/rpc/drive_tasks', { p_limit: 200, p_max_bytes: PLAFOND_OCTETS })
        .filter(function (t) { return !echecs[cle_(t)]; });
      if (!taches.length) break;
      for (var i = 0; i < taches.length && Date.now() - debut < DUREE_MAX_MS; i++) {
        try {
          traiter_(taches[i]);
          faits++;
        } catch (e) {
          echecs[cle_(taches[i])] = true; // les autres photos passent quand même
          messages.push(taches[i].task + ' ' + (taches[i].photo_id || taches[i].drive_id) + ' : ' + e.message);
        }
      }
    }
  } finally {
    deconnecter_();
    verrou.releaseLock();
  }
  console.log(faits + ' opération(s), ' + messages.length + ' échec(s).');
  // Une erreur visible : Google prévient par e-mail le propriétaire du script
  if (messages.length) throw new Error(messages.slice(0, 5).join('\n'));
}

function cle_(t) {
  return t.task + (t.photo_id || t.drive_id);
}

function traiter_(t) {
  if (t.task === 'effacer') {
    var vieux = fichier_(t.drive_id);
    if (vieux) vieux.setTrashed(true); // Google vide sa corbeille après 30 jours
    return fini_(t, t.drive_id);
  }
  if (t.task === 'copier') {
    var image = supabase_('GET', '/storage/v1/object/photos/' + t.class_id + '/' + t.photo_id + ext_(t));
    var copie = dossier_(t).createFile(image.setName(nom_(t)));
    return fini_(t, copie.getId());
  }
  var f = fichier_(t.drive_id);
  // Copie jetée à la main dans Drive : on l'oublie, elle sera refaite au prochain tour
  if (!f) return fini_({ task: 'copier', photo_id: t.photo_id }, null);
  if (t.task === 'deplacer') {
    f.moveTo(dossier_(t));
    return fini_(t, t.drive_id);
  }
  if (t.task === 'liberer') {
    // Jamais d'effacement sans avoir relu la copie
    if (f.getSize() < 100) return fini_({ task: 'copier', photo_id: t.photo_id }, null);
    supabase_('DELETE', '/storage/v1/object/photos', { prefixes: [t.class_id + '/' + t.photo_id + ext_(t)] });
    return fini_(t, t.drive_id);
  }
  throw new Error('Tâche inconnue');
}

function fini_(t, driveId) {
  supabase_('POST', '/rest/v1/rpc/drive_done', {
    p_task: t.task, p_photo: t.photo_id || null, p_drive_id: driveId, p_room: t.room_id || null, p_day: t.taken_on || null
  });
}

/** « 14h05m12 Awa Ndiaye.jpg » (ou .mp4, .webm pour une vidéo) : classées dans l'ordre d'envoi. */
function nom_(t) {
  return Utilities.formatDate(new Date(t.created_at), FUSEAU, "HH'h'mm'm'ss") + ' ' + t.author.replace(/[\\/:*?"<>|]/g, ' ') + ext_(t);
}

/** Extension du fichier dans Supabase. Sans type connu, c'est une photo. */
function ext_(t) {
  if (t.mime === 'video/mp4') return '.mp4';
  if (t.mime === 'video/webm') return '.webm';
  return '.jpg';
}

function fichier_(id) {
  try {
    var f = DriveApp.getFileById(id);
    return f.isTrashed() ? null : f;
  } catch (e) {
    return null;
  }
}

// ---------------------------------------------------------------- Dossiers

var dossiersVus_ = {};

function dossier_(t) {
  var racine = sousDossier_(DriveApp.getRootFolder(), 'racine', RACINE);
  var classe = sousDossier_(racine, t.class_id, t.class_name);
  var matiere = sousDossier_(classe, t.subject_id, t.subject_name);
  var salon = sousDossier_(matiere, t.room_id, t.room_name);
  return sousDossier_(salon, t.room_id + t.taken_on, t.taken_on);
}

/** Retrouve le dossier par son identifiant, pour suivre un salon renommé au lieu d'en créer un deuxième. */
function sousDossier_(parent, cle, nom) {
  if (dossiersVus_[cle]) return dossiersVus_[cle];
  var p = PropertiesService.getScriptProperties();
  var d = null, id = p.getProperty('dossier ' + cle);
  if (id) {
    try {
      d = DriveApp.getFolderById(id);
      if (d.isTrashed()) d = null;
    } catch (e) { /* supprimé : on le recrée */ }
  }
  if (!d) {
    d = parent.createFolder(nom);
    p.setProperty('dossier ' + cle, d.getId());
  } else if (cle !== 'racine' && d.getName() !== nom) {
    d.setName(nom);
  }
  return (dossiersVus_[cle] = d);
}

// ---------------------------------------------------------------- Lecture depuis l'appli

/**
 * L'appli envoie l'identifiant de la photo et le jeton de l'étudiant. C'est
 * Supabase qui décide, avec ce jeton et ses règles habituelles, si cette
 * personne a le droit de voir la photo. Sans droit, la réponse est vide.
 */
function doPost(e) {
  try {
    var q = JSON.parse(e.postData.contents);
    if (!/^[0-9a-f-]{36}$/.test(q.photo) || typeof q.jeton !== 'string') return json_({ ok: false });
    var p = PropertiesService.getScriptProperties();
    var r = UrlFetchApp.fetch(p.getProperty('SUPABASE_URL').replace(/\/+$/, '') + '/rest/v1/photos?select=*&id=eq.' + q.photo, {
      headers: { apikey: p.getProperty('SUPABASE_PUBLIQUE'), Authorization: 'Bearer ' + q.jeton },
      muteHttpExceptions: true
    });
    var lignes = r.getResponseCode() === 200 ? JSON.parse(r.getContentText()) : [];
    var f = lignes.length && lignes[0].drive_id ? fichier_(lignes[0].drive_id) : null;
    if (!f) return json_({ ok: false });
    return json_({ ok: true, type: lignes[0].mime || 'image/jpeg', image: Utilities.base64Encode(f.getBlob().getBytes()) });
  } catch (err) {
    console.error(err.message);
    return json_({ ok: false });
  }
}

/** Ouvrir l'adresse du script dans un navigateur : vérifie qu'il est bien en ligne. */
function doGet() {
  return json_({ ok: true, message: 'Script IMG-HUB en ligne.' });
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// ---------------------------------------------------------------- Supabase

var jeton_ = null;

function connecter_() {
  var p = PropertiesService.getScriptProperties();
  ['SUPABASE_URL', 'SUPABASE_PUBLIQUE', 'DRIVE_PSEUDO', 'DRIVE_MOT_DE_PASSE'].forEach(function (cle) {
    if (!p.getProperty(cle)) throw new Error('Il manque ' + cle + ' dans Paramètres du projet > Propriétés du script.');
  });
  jeton_ = null;
  jeton_ = supabase_('POST', '/auth/v1/token?grant_type=password', {
    email: p.getProperty('DRIVE_PSEUDO') + '@img-hub.invalid', password: p.getProperty('DRIVE_MOT_DE_PASSE')
  }).access_token;
}

/** Ferme la session : sinon il s'en accumulerait une centaine par jour. */
function deconnecter_() {
  if (!jeton_) return;
  try {
    supabase_('POST', '/auth/v1/logout?scope=local', {});
  } catch (e) { /* elle expirera toute seule */ }
  jeton_ = null;
}

function supabase_(methode, chemin, corps) {
  var p = PropertiesService.getScriptProperties();
  var url = p.getProperty('SUPABASE_URL');
  var entetes = { apikey: p.getProperty('SUPABASE_PUBLIQUE') };
  if (jeton_) entetes.Authorization = 'Bearer ' + jeton_;
  var options = { method: methode.toLowerCase(), headers: entetes, muteHttpExceptions: true };
  if (corps) {
    options.contentType = 'application/json';
    options.payload = JSON.stringify(corps);
  }
  var r = UrlFetchApp.fetch(url.replace(/\/+$/, '') + chemin, options);
  if (r.getResponseCode() >= 300) throw new Error('Supabase ' + r.getResponseCode() + ' : ' + r.getContentText().slice(0, 200));
  if (methode === 'GET') return r.getBlob();
  var texte = r.getContentText();
  return texte ? JSON.parse(texte) : null;
}
