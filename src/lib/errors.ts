/**
 * reseau  : réessayer plus tard suffit
 * session : il faut se reconnecter
 * refus   : réessayer ne servira à rien
 */
export type ErrorKind = 'reseau' | 'session' | 'refus';

export class AppError extends Error {
  constructor(
    message: string,
    readonly kind: ErrorKind = 'refus',
    readonly code = '',
  ) {
    super(message);
  }
}

export const OFFLINE = 'Pas de réseau. Réessaie dès que tu captes.';

/** Codes levés par la base (supabase/migrations). */
const CODES: Record<string, string> = {
  CONNEXION_REQUISE: 'Connecte-toi pour continuer.',
  CREATION_FERMEE: 'La création de classe est fermée. Demande le code d’invitation à ton délégué.',
  CODE_INCONNU: 'Ce code ne correspond à aucune classe. Vérifie-le avec ton délégué.',
  EXCLU: 'Un délégué t’a retiré de cette classe. Vois avec lui pour être réadmis.',
  DELEGUE_REQUIS: 'Seul un délégué peut faire ça.',
  DERNIER_DELEGUE: 'La classe doit garder au moins un délégué. Nommes-en un autre d’abord.',
  MEMBRE_INCONNU: 'Cette personne ne fait plus partie de la classe.',
  POUR_SOI: 'Change ton propre mot de passe depuis la page Classe.',
  AUTRE_CLASSE: 'Ce membre appartient aussi à une autre classe : tu ne peux pas créer de code pour lui.',
  MOT_DE_PASSE_COURT: 'Le mot de passe doit faire entre 8 et 72 caractères.',
  NOTE_REFUSEE: 'Seuls l’auteur ou un délégué peuvent régler ça.',
  PSEUDO_INVALIDE: 'Pseudo invalide : 3 à 24 lettres minuscules, chiffres, points ou tirets.',
};

export function fromCode(message: string): AppError | null {
  const code = Object.keys(CODES).find((c) => message.includes(c));
  return code ? new AppError(CODES[code], 'refus', code) : null;
}

export const messageOf = (e: unknown) =>
  e instanceof AppError ? e.message : 'Une erreur inattendue est survenue. Réessaie.';
