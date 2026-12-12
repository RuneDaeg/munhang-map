import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/postcss';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { pdfCMapAssets } from '../scripts/pdf-cmap-assets';

const desktopDir = path.dirname(fileURLToPath(import.meta.url));
const projectDir = path.dirname(desktopDir);
const sourceNotice = '/*! dorms-check:provenance | 문항맵 · Rune | https://dorms.school/s/h8dqt5 | 이용·보호 안내: usage.html | 소스코드: MIT */';

export default defineConfig({
  root: path.join(desktopDir, 'renderer'),
  base: './',
  publicDir: path.join(projectDir, 'public'),
  resolve: {
    alias: {
      '@': projectDir,
    },
  },
  css: {
    postcss: {
      plugins: [tailwindcss()],
    },
  },
  plugins: [
    react(),
    pdfCMapAssets(),
    {
      name: 'usage-notice-headers',
      generateBundle: {
        order: 'post',
        handler(_, bundle) {
          for (const asset of Object.values(bundle)) {
            if (asset.type === 'chunk' && !asset.code.startsWith(sourceNotice)) {
              // Vite can prepend its preload map ahead of the bundle banner.
              asset.code = sourceNotice + '\n' + asset.code.replace(sourceNotice, '');
            } else if (asset.type === 'asset' && asset.fileName.endsWith('.css')) {
              const css = typeof asset.source === 'string' ? asset.source : Buffer.from(asset.source).toString('utf8');
              asset.source = sourceNotice + '\n' + css;
            }
          }
        },
      },
    },
  ],
  build: {
    outDir: path.join(desktopDir, 'renderer-dist'),
    emptyOutDir: true,
    rolldownOptions: { output: { postBanner: sourceNotice } },
  },
});
