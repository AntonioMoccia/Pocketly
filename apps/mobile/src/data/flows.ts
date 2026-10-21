/**
 * Passaggi fra schermate condivisi dai flussi di movimenti e ripartizioni:
 * gli stessi redirect delle Server Action del sito.
 */
import { router, type Href } from "expo-router";

/**
 * Fine della coda guidata, come il sito (`/?done=categorize`): la pila dei
 * movimenti torna alla lista e si apre la Home con "Coda finita".
 */
export function finishCategorizeQueue() {
  if (router.canDismiss()) router.dismissAll();
  router.navigate("/?done=categorize" as Href);
}
