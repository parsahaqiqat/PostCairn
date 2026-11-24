import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, searchForWorkspaceRoot } from 'vite';

export default defineConfig(({ mode }) => {
  const directory = mode === 'specimen' ? 'generated' : 'chartaab';
  const theme = fileURLToPath(new URL(`../../packages/ui/src/${directory}/theme.css`, import.meta.url));
  if (!existsSync(theme)) {
    throw new Error('Specimen theme is missing. Run pnpm design:sync with the brand credentials.');
  }

  const metadata = new URL(`../../packages/ui/src/${directory}/metadata.json`, import.meta.url);
  const provenance = JSON.parse(readFileSync(metadata, 'utf8'));
  const actualHash = createHash('sha256').update(readFileSync(theme)).digest('hex');
  if (actualHash !== provenance.themeSha256 || !Array.isArray(provenance.themes)
    || provenance.source !== 'https://specimen.ariaashrafi.com/api/v1'
    || (directory === 'chartaab' && (provenance.brand !== 'chartaab' || !provenance.revision))) {
    throw new Error('Specimen theme and metadata do not match. Run pnpm design:sync again.');
  }
  const assets = JSON.parse(readFileSync(new URL('../../packages/specimen/brands/chartaab-assets.json', import.meta.url), 'utf8'));
  for (const { file, sha256 } of assets.assets) {
    const artwork = readFileSync(new URL(`./public/brand/${file}`, import.meta.url));
    if (createHash('sha256').update(artwork).digest('hex') !== sha256) {
      throw new Error(`The Chartaab asset ${file} does not match the Specimen snapshot.`);
    }
  }
  const themes = provenance.themes;

  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'alexandria-license',
        apply: 'build',
        generateBundle() {
          const license = new URL('../../Alexandria/OFL.txt', import.meta.url);
          this.emitFile({
            type: 'asset',
            fileName: 'Alexandria-OFL.txt',
            source: readFileSync(license, 'utf8'),
          });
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
