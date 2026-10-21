/**
 * Pagine del sito aperte dall'app: le poche cose che passano dal browser
 * (consenso bancario, configurazione iniziale). Il server dell'app e
 * l'indirizzo del sito, quindi le pagine stanno allo stesso indirizzo.
 */
import { currentServer } from "./api";

export function webUrl(path: string): string {
  return `${currentServer() ?? ""}${path}`;
}
