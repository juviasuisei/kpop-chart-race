import { defineConfig, type Plugin } from 'vite';
import { relative, resolve, isAbsolute } from 'path';
import { existsSync, readdirSync } from 'fs';

const PHOTO_DIR = resolve(__dirname, 'public/assets/artists');
const VIRTUAL_ID = 'virtual:artist-photo-files';
const RESOLVED_ID = '\0' + VIRTUAL_ID;

/**
 * Exposes the file names in public/assets/artists/ as a build-time list, so
 * the static site knows which artist photos (and which years) exist without
 * a directory listing or per-file probing requests. Dev server: adding or
 * removing a photo reloads the page.
 */
function artistPhotoFiles(): Plugin {
  return {
    name: 'artist-photo-files',
    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : null;
    },
    load(id) {
      if (id !== RESOLVED_ID) return null;
      const files = existsSync(PHOTO_DIR)
        ? readdirSync(PHOTO_DIR).filter(f => f.endsWith('.png')).sort()
        : [];
      return `export default ${JSON.stringify(files)};`;
    },
    configureServer(server) {
      server.watcher.add(PHOTO_DIR);
      const refresh = (file: string) => {
        const rel = relative(PHOTO_DIR, file);
        if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED_ID);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('add', refresh);
      server.watcher.on('unlink', refresh);
    },
  };
}

export default defineConfig({
  base: '/kpop-chart-race/',
  plugins: [artistPhotoFiles()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        prototype: resolve(__dirname, 'prototype.html'),
      },
    },
  },
});
