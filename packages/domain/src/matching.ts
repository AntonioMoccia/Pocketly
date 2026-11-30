/**
 * Abbinamento tra cose scritte a mano e cose lette dalla banca.
 *
 * Chi scrive una spesa o un'entrata a mano e poi importa l'estratto conto (o
 * collega la banca) non deve ritrovarsela due volte. Due righe sono la stessa
 * quando stanno sullo stesso conto, hanno lo stesso importo e date vicine.
 *
 * La regola che non si piega: si abbina solo quando la scelta e una. Se una
 * riga ha due candidati, o un candidato e conteso da due righe, non si tocca
 * niente: meglio un doppione visibile che due movimenti fusi per sbaglio.
 */
import { daysBetween, type IsoDate } from "./date";

export type MatchItem = {
  id: string;
  /** Il conto principale: un Pocket conta come il conto che lo contiene. */
  home: string;
  date: IsoDate;
  /** Centesimi, con il segno. */
  amount: number;
};

/** Giorni di tolleranza tra la data scritta a mano e quella della banca. */
export const MATCH_DAYS = 5;

function matches(a: MatchItem, b: MatchItem, days: number): boolean {
  return a.home === b.home && a.amount === b.amount && Math.abs(daysBetween(a.date, b.date)) <= days;
}

/**
 * Coppie `[sinistra, destra]` senza ambiguita: ognuna delle due righe ha
 * esattamente un candidato, ed e l'altra.
 */
export function uniquePairs(
  left: MatchItem[],
  right: MatchItem[],
  days: number = MATCH_DAYS,
): Array<[string, string]> {
  const leftCandidates = new Map(left.map((item) => [item.id, right.filter((other) => matches(item, other, days))]));
  const rightCandidates = new Map(right.map((item) => [item.id, left.filter((other) => matches(other, item, days))]));

  const pairs: Array<[string, string]> = [];
  for (const item of left) {
    const candidates = leftCandidates.get(item.id) ?? [];
    if (candidates.length !== 1) continue;
    const [only] = candidates;
    if (!only) continue;
    const back = rightCandidates.get(only.id) ?? [];
    if (back.length === 1 && back[0]?.id === item.id) pairs.push([item.id, only.id]);
  }
  return pairs;
}
