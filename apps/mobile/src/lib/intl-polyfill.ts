/**
 * Hermes non ha Intl.PluralRules ne Intl.RelativeTimeFormat: senza, i testi
 * con plurali ({n, plural, ...}) non si formattano e use-intl mostra la
 * chiave. I polyfill di FormatJS sono JavaScript puro, quindi vanno anche in
 * Expo Go; si caricano solo dove mancano.
 */
import "@formatjs/intl-pluralrules/polyfill.js";
import "@formatjs/intl-pluralrules/locale-data/it.js";
import "@formatjs/intl-pluralrules/locale-data/en.js";
import "@formatjs/intl-relativetimeformat/polyfill.js";
import "@formatjs/intl-relativetimeformat/locale-data/it.js";
import "@formatjs/intl-relativetimeformat/locale-data/en.js";
