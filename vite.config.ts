import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const MIME_BY_EXT: Record<string, string> = {
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.txt': 'text/plain; charset=utf-8',
};

function localCustomPackMiddleware(): Plugin {
  const packRoot = path.resolve(process.cwd(), '.krunked-dweller-assets');
  return {
    name: 'krunked-dweller-local-custom-pack',
    configureServer(server) {
      server.middlewares.use('/custom-pack', (req, res, next) => {
        if (!req.url) {
          next();
          return;
        }
        const cleanUrl = decodeURIComponent(req.url.split('?')[0]);
        const normalized = path.normalize(cleanUrl).replace(/^([/\\])+/, '');
        const fullPath = path.resolve(packRoot, normalized);
        if (!fullPath.startsWith(packRoot)) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }
        if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
          res.statusCode = 404;
          res.end('Not Found');
          return;
        }
        const ext = path.extname(fullPath).toLowerCase();
        res.setHeader('Content-Type', MIME_BY_EXT[ext] ?? 'application/octet-stream');
        res.setHeader('Cache-Control', 'no-cache');
        fs.createReadStream(fullPath).pipe(res);
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [localCustomPackMiddleware()],
  server: {
    port: 5173,
    host: '127.0.0.1',
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
  },
});
