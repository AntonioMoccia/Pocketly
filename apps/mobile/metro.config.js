/**
 * Metro nel monorepo. Il sito usa una React diversa da quella dell'app
 * (l'app segue l'SDK di Expo Go installato sui telefoni): le librerie
 * installate nella radice, come use-intl o react-query, troverebbero la React
 * del sito e l'app ne caricherebbe due. Qui react, react-dom e react-native si
 * risolvono sempre dalla cartella dell'app.
 */
const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

const PINNED = new Set(["react", "react-dom", "react-native"]);
// Un file qualunque dell'app: la ricerca di node_modules parte da qui.
const fromApp = path.join(__dirname, "package.json");

const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = upstream ?? context.resolveRequest;
  if (PINNED.has(moduleName.split("/")[0])) {
    return resolve({ ...context, originModulePath: fromApp }, moduleName, platform);
  }
  return resolve(context, moduleName, platform);
};

module.exports = config;
