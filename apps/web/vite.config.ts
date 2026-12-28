import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { createReadStream, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';

// The Vite root is apps/web; environment files live at the repository root.
const envDir = '../..';
const seedDir = fileURLToPath(new URL('../../content/media/seed/', import.meta.url));

/** Serves curated photos to the mock. With the API they come from its folder, as from Caddy later. */
function seedMedia(): Plugin {
  return {
    name: 'snaptrip-seed-media',
    configureServer(server) {
      server.middlewares.use('/uploads', (req, res) => {
        const match = /^\/seed\/([a-z0-9-]+\/[a-z0-9-]+\.webp)$/.exec(req.url?.split('?')[0] ?? '');
        const file = match && seedDir + match[1];
        if (!file || !existsSync(file)) {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.setHeader('Content-Type', 'image/webp');
        createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const provider = loadEnv(mode, envDir).VITE_DATA_PROVIDER ?? 'mock';
  const api = { target: `http://127.0.0.1:${process.env.API_PORT ?? 3000}`, xfwd: true };
  if (command === 'build' && provider !== 'http') {
    throw new Error('Production builds require VITE_DATA_PROVIDER=http');
  }
  return {
    envDir,
    cacheDir: `node_modules/.vite/${provider}`,
    plugins: [react(), tailwindcss(), ...(provider === 'mock' ? [seedMedia()] : [])],
    define: { 'import.meta.env.VITE_DATA_PROVIDER': JSON.stringify(provider) },
    server: {
      port: Number(process.env.WEB_PORT ?? 5173),
      strictPort: true,
      fs: { allow: ['../..'] },
      // One origin for the page and the API, as behind Caddy: the session cookie depends on it.
      ...(provider === 'http' && { proxy: { '/api': api, '/uploads': api } }),
    },
  };
});
