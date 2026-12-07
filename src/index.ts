// Imports Node built-ins only.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `.ts` in the source, `.js` in the emitted package.
const ext = path.extname(import.meta.url);

/** The wrapper of a reader script that runs as a child process. */
export const WRAPPER = fileURLToPath(new URL(`./wrapper${ext}`, import.meta.url));
