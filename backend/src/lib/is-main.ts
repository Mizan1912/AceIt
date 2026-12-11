import { pathToFileURL } from "node:url";

/** True when the module is the script node was started with. Works on Windows paths too. */
export const isMain = (metaUrl: string) =>
  !!process.argv[1] && metaUrl === pathToFileURL(process.argv[1]).href;
