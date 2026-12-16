import fichier from '../imghub.config.json';

// Les variables VITE_* servent uniquement aux tests locaux.
const url = import.meta.env.VITE_SUPABASE_URL ?? fichier.supabaseUrl;
const key = import.meta.env.VITE_SUPABASE_KEY ?? fichier.supabaseKey;

export const config = {
  url: url.trim().replace(/\/+$/, ''),
  key: key.trim(),
  /** Adresse du script Google (drive/Code.gs), vide si le Drive n'est pas branché. */
  drive: (import.meta.env.VITE_DRIVE_URL ?? fichier.scriptDrive).trim(),
  google: Boolean(fichier.connexionGoogle),
};

/** Sans Supabase configuré, l'appli tourne en mode essai : tout reste sur l'appareil. */
export const demo = !config.url || !config.key;

/** Démonstration hébergée dans un cadre qui interdit caméra intégrée, partage et téléchargement. */
export const apercu = import.meta.env.VITE_APERCU === '1';

/** Adresse publique de l'appli, pour les invitations. */
export const appUrl = () => location.origin + location.pathname;
