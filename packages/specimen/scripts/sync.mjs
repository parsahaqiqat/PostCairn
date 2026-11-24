import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import postcss from 'postcss';

const source = 'https://specimen.ariaashrafi.com/api/v1';
const sizeLimit = 5_000_000;
const output = fileURLToPath(new URL('../../ui/src/generated/', import.meta.url));
const semanticPaths = [
  'color.background.canvas', 'color.background.surface', 'color.background.elevated',
  'color.text.primary', 'color.text.secondary', 'color.text.inverse',
  'color.border.default', 'color.border.focus',
  'color.action.primary.background', 'color.action.primary.text',
  'color.status.success', 'color.status.warning', 'color.status.danger',
  'font.family.body', 'font.size.body', 'font.size.heading',
  'space.1', 'space.2', 'space.3', 'space.4', 'space.5', 'space.6', 'space.7', 'space.8',
  'radius.sm', 'radius.md', 'radius.lg', 'shadow.popover',
  'motion.duration.short', 'motion.duration.medium',
];
const optionalPaths = [
  'color.navigation.background', 'color.navigation.text', 'color.action.selected', 'font.family.mono',
];
const allowedFunctions = new Set([
  'rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch', 'color',
  'color-mix', 'light-dark', 'var', 'calc', 'min', 'max', 'clamp', 'cubic-bezier', 'steps', 'linear',
]);
const hash = (body) => createHash('sha256').update(body).digest('hex');

async function responseText(response) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Specimen returned an empty response');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let body = '';
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > sizeLimit) throw new Error('Specimen response exceeds the size limit');
      body += decoder.decode(value, { stream: true });
    }
    return body + decoder.decode();
  } finally {
    await reader.cancel();
  }
}

function isObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function parseJson(body, description) {
  try {
    return JSON.parse(body);
  } catch {
    throw new Error(`Invalid JSON in ${description}`);
  }
}

function responseData(body, type, extension) {
  if (type === 'application/json' || type.endsWith('+json')) {
    const parsed = parseJson(body, `Specimen ${extension} export`);
    if (parsed?.error) throw new Error(`Specimen returned an error for the ${extension} export`);
    return parsed?.data ?? parsed;
  }
  if (extension === 'css' && type === 'text/css') return body;
  throw new Error(`Unexpected content type for the Specimen ${extension} export`);
}

async function downloadTokens(slug, key, extension, cached) {
  const file = `specimen.tokens.${extension}`;
  const prior = cached?.[extension];
  const priorBody = await readFile(join(output, file), 'utf8').catch(() => null);
  const canRevalidate = prior?.etag && priorBody !== null && hash(priorBody) === prior.sha256;

  const response = await fetch(`${source}/brands/${encodeURIComponent(slug)}/tokens.${extension}`, {
    headers: {
      Authorization: `Bearer ${key}`,
      ...(canRevalidate ? { 'If-None-Match': prior.etag } : {}),
    },
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  });
  if (response.status === 304 && canRevalidate) return { file, content: priorBody, provenance: prior, status: 304 };
  if (!response.ok) throw new Error(`Specimen ${extension}: HTTP ${response.status}`);

  const body = await responseText(response);
  if (body.includes(key)) throw new Error('Specimen returned the credential in its response');
  const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
  const data = responseData(body, type, extension);
  let content;
  if (extension === 'css') {
    content = typeof data === 'string' ? data : data?.css;
    if (typeof content !== 'string') throw new Error('Specimen returned an invalid CSS export');
  } else {
    if ((!isObject(data) && !Array.isArray(data)) || Object.keys(data).length === 0) {
      throw new Error('Specimen returned an empty or invalid token inventory');
    }
    content = JSON.stringify(data, null, 2) + '\n';
  }

  const etag = response.headers.get('etag');
  const version = response.headers.get('x-content-version');
  if (content.includes(key) || etag?.includes(key) || version?.includes(key)) {
    throw new Error('Specimen returned the credential in its response');
  }
  return { file, content, provenance: { etag, version, sha256: hash(content) }, status: response.status };
}

async function brandVersion(slug, key) {
  const response = await fetch(`${source}/brands/${encodeURIComponent(slug)}`, {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Specimen brand: HTTP ${response.status}`);
  const version = response.headers.get('x-content-version');
  await response.body?.cancel();
  return version;
}

function buildTheme(css, mapping) {
  let stylesheet;
  try {
    stylesheet = postcss.parse(css);
  } catch {
    throw new Error('Could not parse the Specimen stylesheet');
  }

  const provided = new Set();
  const themes = new Set(['system', 'light']);
  const themeSelector = /\[data-theme\s*=\s*["']?(dark|contrast)["']?\s*\]/g;
  const allowedMedia = /^\(prefers-(color-scheme:\s*(dark|light)|contrast:\s*more|reduced-motion:\s*reduce)\)$/;
  stylesheet.walkComments((comment) => comment.remove());
  stylesheet.walkAtRules((rule) => {
    if (rule.name !== 'media' || !allowedMedia.test(rule.params) || rule.parent.type !== 'root') {
      throw new Error('Specimen stylesheet contains an unsupported at-rule');
    }
  });
  stylesheet.walkRules((rule) => {
    const supportedSelector = /^(?::root|html)?(?:\[data-theme\s*=\s*["']?[a-zA-Z0-9_-]+["']?\]|:not\(\[data-theme\]\))?$|^\.[a-zA-Z0-9_-]+$/;
    if (rule.parent.type === 'rule' || !rule.selectors.every((selector) => selector && supportedSelector.test(selector))) {
      throw new Error('Specimen stylesheet contains an unsupported theme selector');
    }
    if (rule.parent.type === 'root') {
      for (const [, theme] of rule.selector.matchAll(themeSelector)) themes.add(theme);
    }
  });
  stylesheet.walkDecls((declaration) => {
    const value = declaration.value;
    if (declaration.parent.type !== 'rule'
      || (!/^--[\w-]+$/.test(declaration.prop) && declaration.prop !== 'color-scheme')
      || /[\\@]/.test(value)
      || [...value.matchAll(/([\w-]+)\s*\(/g)].some(([, fn]) => !allowedFunctions.has(fn.toLowerCase()))) {
      throw new Error('Specimen stylesheet contains an unsupported token declaration');
    }
    if (declaration.parent.parent.type === 'root'
      && declaration.parent.selectors.some((selector) => /^(:root|html)$/.test(selector))) {
      provided.add(declaration.prop);
    }
  });

  const aliases = postcss.rule({ selector: ':root' });
  for (const path of [...semanticPaths, ...optionalPaths]) {
    const name = path.replaceAll('.', '-');
    const target = mapping[path] ?? `--${name}`;
    if (!provided.has(target)) {
      if (optionalPaths.includes(path) && !mapping[path]) continue;
      throw new Error(`Missing base theme variable for ${path}`);
    }
    if (target !== `--pc-${name}`) {
      aliases.append({ prop: `--pc-${name}`, value: `var(${target})` });
    }
  }
  stylesheet.append(aliases);
  return { css: stylesheet.toString() + '\n', themes: [...themes] };
}

async function writeAtomic(file, contents, directory = output) {
  const path = join(directory, file);
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, contents, { mode: 0o600, flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function sync() {
  const key = process.env.SPECIMEN_API_KEY?.trim();
  const slug = process.env.SPECIMEN_BRAND_SLUG || 'chartaab';
  const check = process.argv.includes('--check');
  const snapshot = process.argv.includes('--snapshot');
  if (!key || !/^dsp_[a-zA-Z0-9_-]{24,128}$/.test(key) || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(slug)) {
    throw new Error('Set a valid SPECIMEN_API_KEY and brand slug');
  }
  if ((check || snapshot) && slug !== 'chartaab') throw new Error('The bundled theme uses the Chartaab brand');
  if (check && snapshot) throw new Error('Choose either --check or --snapshot');
  if (process.env.SPECIMEN_BASE_URL && process.env.SPECIMEN_BASE_URL.replace(/\/$/, '') !== source) {
    throw new Error('SPECIMEN_BASE_URL must match the approved Specimen endpoint');
  }

  const mapFile = process.env.SPECIMEN_TOKEN_MAP;
  const brandMap = new URL(`../brands/${slug}.json`, import.meta.url);
  const mappingBody = mapFile
    ? await readFile(mapFile, 'utf8')
    : await readFile(brandMap, 'utf8').catch((error) => {
      if (error.code === 'ENOENT') return '{}';
      throw error;
    });
  const mapping = parseJson(mappingBody, 'the token map');
  if (!isObject(mapping) || Object.entries(mapping).some(([path, variable]) =>
    ![...semanticPaths, ...optionalPaths].includes(path)
    || typeof variable !== 'string' || !/^--[\w-]+$/.test(variable))) {
    throw new Error('The token map must map known semantic paths to CSS custom property names');
  }

  const previous = await readFile(join(output, 'metadata.json'), 'utf8').then(JSON.parse).catch(() => null);
  const cached = previous?.brand === slug ? previous.exports : null;
  const [stylesheet, inventory, contentVersion] = await Promise.all([
    downloadTokens(slug, key, 'css', cached),
    downloadTokens(slug, key, 'json', cached),
    brandVersion(slug, key),
  ]);
  const theme = buildTheme(stylesheet.content, mapping);
  const revision = /\bversion (\d+)\b/i.exec(stylesheet.content)?.[1] ?? null;
  if (slug === 'chartaab') {
    const description = JSON.parse(inventory.content).$description;
    const inventoryRevision = /\bversion (\d+)\b/i.exec(description ?? '')?.[1];
    if (!revision || revision !== inventoryRevision) throw new Error('Chartaab CSS and JSON must have the same token revision');
  }
  const metadata = {
    source,
    brand: slug,
    revision,
    brandContentVersion: contentVersion,
    exports: { css: stylesheet.provenance, json: inventory.provenance },
    themeSha256: hash(theme.css),
    themes: theme.themes,
  };
  const provenance = JSON.stringify(metadata, null, 2) + '\n';
  if (theme.css.includes(key) || provenance.includes(key)) {
    throw new Error('Generated assets contain the Specimen credential');
  }

  const directory = fileURLToPath(new URL('../../ui/src/chartaab/', import.meta.url));
  const exportStatus = `CSS HTTP ${stylesheet.status}, JSON HTTP ${inventory.status}`;
  if (check) {
    const bundled = JSON.parse(await readFile(join(directory, 'metadata.json'), 'utf8'));
    const bundledTheme = await readFile(join(directory, 'theme.css'), 'utf8');
    if (bundled.source !== source || bundled.brand !== slug || bundled.revision !== revision
      || bundled.themeSha256 !== metadata.themeSha256 || hash(bundledTheme) !== metadata.themeSha256
      || bundled.exports?.css?.sha256 !== metadata.exports.css.sha256
      || bundled.exports?.json?.sha256 !== metadata.exports.json.sha256) {
      throw new Error('The bundled Chartaab tokens differ from Specimen. Run pnpm design:sync --snapshot to update them.');
    }
    console.log(`Verified bundled Chartaab revision ${revision} against Specimen (${exportStatus}).`);
    return;
  }

  await mkdir(output, { recursive: true, mode: 0o700 });
  await writeAtomic(stylesheet.file, stylesheet.content);
  await writeAtomic(inventory.file, inventory.content);
  await writeAtomic('metadata.json', provenance);
  await writeAtomic('theme.css', theme.css);
  if (snapshot) {
    await mkdir(directory, { recursive: true });
    await writeAtomic('theme.css', theme.css, directory);
    await writeAtomic('metadata.json', provenance, directory);
  }
  console.log(`Synchronized ${slug} tokens from Specimen (${exportStatus}).`);
}

sync().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
