import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";

/**
 * Determine whether the current ES module URL matches the process entry script,
 * resolving symlinks when possible.
 */
export function isMainModule(
  moduleUrl: string,
  entry: string | undefined = process.argv[1],
): boolean {
  if (!entry) return false;
  try {
    return moduleUrl === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return moduleUrl === pathToFileURL(entry).href;
  }
}
