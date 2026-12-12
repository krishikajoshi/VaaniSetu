import { registerHooks } from "node:module";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const source = fileURLToPath(new URL("../src/", import.meta.url));
const sourceUrl = pathToFileURL(source).href;

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) return next(pathToFileURL(resolve(source, specifier.slice(2) + ".ts")).href, context);
    if (specifier.startsWith(".") && !extname(specifier) && context.parentURL?.startsWith(sourceUrl)) {
      return next(pathToFileURL(resolve(dirname(fileURLToPath(context.parentURL)), specifier + ".ts")).href, context);
    }
    return next(specifier, context);
  },
});
