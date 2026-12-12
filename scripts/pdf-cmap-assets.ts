import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Plugin } from 'vite';

// Keep the full mapping set with its upstream notice. A PDF can refer to
// another built-in CMap while decoding its first one.
export function pdfCMapAssets(): Plugin {
  const require = createRequire(import.meta.url);
  const directory = path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), 'cmaps');
  const names = new Set(['LICENSE', ...readdirSync(directory).filter(name => name.endsWith('.bcmap'))]);
  return {
    name: 'pdf-cmap-assets',
    applyToEnvironment: environment => environment.name === 'client',
    configureServer(server) {
      server.middlewares.use('/pdf-cmaps', (req, res, next) => {
        const name = (req.url || '').split('?')[0].slice(1);
        if (!names.has(name) || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
        res.setHeader('Content-Type', name === 'LICENSE' ? 'text/plain; charset=utf-8' : 'application/octet-stream');
        res.end(req.method === 'HEAD' ? undefined : readFileSync(path.join(directory, name)));
      });
    },
    generateBundle() {
      for (const name of names) {
        this.emitFile({ type: 'asset', fileName: 'pdf-cmaps/' + name, source: readFileSync(path.join(directory, name)) });
      }
    },
  };
}
