import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, searchForWorkspaceRoot } from 'vite';

export default defineConfig(() => {
  const brand = new URL('../../packages/ui/src/chartaab/', import.meta.url);
  const theme = fileURLToPath(new URL('theme.css', brand));
  if (!existsSync(theme)) {
    throw new Error('The bundled Chartaab theme is missing. Restore it from the repository.');
  }

  const snapshot = JSON.parse(readFileSync(new URL('metadata.json', brand), 'utf8'));
  const actualHash = createHash('sha256').update(readFileSync(theme)).digest('hex');
  if (actualHash !== snapshot.themeSha256 || !Array.isArray(snapshot.themes)
    || snapshot.brand !== 'chartaab' || snapshot.product !== 'postcairn' || !snapshot.revision) {
    throw new Error('The bundled Chartaab theme and its metadata do not match.');
  }
  for (const file of ['symbol.svg', 'wordmark.svg', 'favicon.svg', 'favicon-32.png', 'icons.svg', 'trail-map.svg', 'manifest.webmanifest',
    'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'maskable-512.png']) {
    const artwork = readFileSync(new URL(`./public/brand/${file}`, import.meta.url));
    if (createHash('sha256').update(artwork).digest('hex') !== snapshot.assets?.[file]) {
      throw new Error(`The Chartaab asset ${file} does not match the bundled snapshot.`);
    }
  }
  const themes = snapshot.themes;

  return {
    build: { license: { fileName: 'third-party-licenses.txt' } },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'asset-licenses',
        apply: 'build',
        generateBundle() {
          const license = new URL('../../Alexandria/OFL.txt', import.meta.url);
          this.emitFile({
            type: 'asset',
            fileName: 'Alexandria-OFL.txt',
            source: readFileSync(license, 'utf8'),
          });
          this.emitFile({ type: 'asset', fileName: 'Vazirmatn-OFL.txt',
            source: readFileSync(new URL('../../brand/fonts-src/Vazirmatn-OFL.txt', import.meta.url), 'utf8') });
          const tailwind = pathToFileURL(createRequire(import.meta.url).resolve('tailwindcss/package.json'));
          this.emitFile({ type: 'asset', fileName: 'Tailwind-LICENSE.txt',
            source: readFileSync(new URL('LICENSE', tailwind), 'utf8') });
        },
      },
    ],
    resolve: { alias: { '@postcairn/theme.css': theme } },
    define: { __POSTCAIRN_THEMES__: JSON.stringify(themes) },
    server: {
      fs: { allow: [searchForWorkspaceRoot(process.cwd())] },
    },
  };
});
