import type { Slot } from '../backend/types';

export const DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/**
 * Créneau en cours. On photographie souvent juste après la sonnerie : le cours
 * garde la main 20 minutes après la fin, sauf si le suivant a commencé.
 */
export function slotAt(slots: Slot[], now: Date): Slot | undefined {
  const day = now.getDay() || 7, m = now.getHours() * 60 + now.getMinutes();
  const today = slots.filter((s) => s.weekday === day);
  return today.find((s) => m >= minutes(s.starts) && m < minutes(s.ends))
    ?? today.filter((s) => m >= minutes(s.ends) && m < minutes(s.ends) + 20).sort((a, b) => minutes(b.ends) - minutes(a.ends))[0];
}
/** Deux cours au même moment : sûrement une erreur de saisie. */
export const overlaps = (a: Slot, b: Slot) => a.weekday === b.weekday && a.starts < b.ends && b.starts < a.ends;
