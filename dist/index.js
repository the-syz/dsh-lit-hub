// dsh-lit-hub — host half.
//
// Two things live here:
//   1. /lit-hub/*   : the routes behind the library panel (scan, adopt, inbox,
//                     platforms, paper operations, decisions).
//   2. vendored 论文伴读 : the reader page, its transcription/search/study tools
//                     and its /paper-reader/* routes. The reader code is a MIT
//                     copy of @ggboy123/dsh-paper-reader — see
//                     vendor/paper-reader/NOTICE.md.
//
// The reader shares the same data directory as the library, so its dataDir is a
// getter: changing the managed root in settings takes effect immediately.
import { registerRoutes as registerHttp } from './host.js';
import { resolveLibraryRoot } from './config.js';
import { apply as applyReader } from '../vendor/paper-reader/dist/index.js';
import { registerLitTools } from './lit-tools.js';

export const inject = ['tools'];

/** Config handed to the vendored reader: only dataDir, resolved on every access. */
const readerConfig = {
  get dataDir() {
    try {
      return resolveLibraryRoot({});
    } catch {
      return undefined;
    }
  },
};

export function apply(ctx, config = {}) {
  ctx.inject(['webServer', 'connection', 'sessionController', 'workspaceController'], (rctx) => registerHttp(rctx, config));

  try {
    registerLitTools(ctx, config);
  } catch (err) {
    console.error('[dsh-lit-hub] lit_search tool failed to register:', err && err.message ? err.message : err);
  }

  if (config.reader === false) return;
  try {
    applyReader(ctx, readerConfig);
  } catch (err) {
    console.error('[dsh-lit-hub] reader (vendored 论文伴读) failed to start:', err && err.message ? err.message : err);
  }
}
