import { useEffect, useState } from 'react';
import DOMPurify from 'dompurify';
import type { EmbeddedImage } from './mail';
import alexandria from '../../../Alexandria/Alexandria-VariableFont_wght.ttf?url';
import { fontStack, type MailFont } from '../../../packages/mail-format/fonts.mjs';

const imageType = /^image\/(png|jpeg|gif|webp)$/;
const imageLimit = 4 * 1024 * 1024;
const fontUrl = new URL(alexandria, window.location.origin);

function readerStyle(font: MailFont) {
  const root = getComputedStyle(document.documentElement);
  const color = (property: string, fallback: string) => {
    const value = root.getPropertyValue(property).trim();
    return /^#[0-9a-f]{3,8}$/i.test(value) ? value : fallback;
  };
  const value = root.getPropertyValue('--pc-font-size-body').trim();
  const size = /^\d+(\.\d+)?(px|rem)$/.test(value) ? value : '1rem';
  const lineHeight = root.getPropertyValue('--leading-long').trim();
  const leading = /^\d+(\.\d+)?$/.test(lineHeight) ? lineHeight : '1.9';
  const scheme = root.colorScheme === 'dark' ? 'dark' : 'light';
  return `@font-face{font-family:Alexandria;src:url("${fontUrl.href}") format("truetype");font-weight:100 900;font-display:swap}
    :root{color-scheme:${scheme};color:${color('--pc-color-text-primary', 'CanvasText')};background:${color('--pc-color-background-surface', 'Canvas')}}
    body{font:${size}/${leading} ${fontStack(font)};margin:0;overflow-wrap:anywhere}pre,div[dir]{white-space:pre-wrap}
    [align=left]{text-align:left}[align=right]{text-align:right}[align=center]{text-align:center}img,table{max-width:100%}img{height:auto}`;
}

async function readImage(href: string, signal: AbortSignal): Promise<string | null> {
  try {
    const response = await fetch(href, { signal, credentials: 'same-origin', cache: 'no-store' });
    if (!response.ok || !imageType.test(response.headers.get('content-type') ?? '')) return null;
    const blob = await response.blob();
    if (blob.size > imageLimit) return null;
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function cidOf(source: string) {
  if (!/^cid:/i.test(source)) return '';
  try { return decodeURIComponent(source.slice(4)).replace(/^<|>$/g, ''); } catch { return ''; }
}

export default function FormattedMessage({ markup, images, font }: { markup: string; images?: EmbeddedImage[]; font: MailFont }) {
  const [formatted, setFormatted] = useState('');
  const [style, setStyle] = useState(() => readerStyle(font));
  useEffect(() => {
    const update = () => setStyle(readerStyle(font));
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', update);
    update();
    return () => { observer.disconnect(); media.removeEventListener('change', update); };
  }, [font]);
  useEffect(() => {
    const controller = new AbortController();
    const safe = DOMPurify.sanitize(markup, {
      ALLOWED_TAGS: ['p', 'div', 'span', 'br', 'hr', 'blockquote', 'pre', 'code', 'b', 'strong', 'i', 'em', 'u',
        'li', 'ol', 'ul', 'table', 'thead', 'tr', 'td', 'th', 'tbody', 'h1', 'h2', 'h3', 'bdi', 'img'],
      ALLOWED_ATTR: ['dir', 'align', 'lang', 'src', 'alt'],
      ADD_URI_SAFE_ATTR: ['dir', 'align', 'lang'],
      ALLOWED_URI_REGEXP: /^cid:[^\s<>]+$/i,
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: false,
      RETURN_DOM_FRAGMENT: true,
    }) ?? document.createDocumentFragment();
    const references = new Map(images?.map((image) => [image.cid.replace(/^<|>$/g, ''), image]));
    let remaining = 12 * 1024 * 1024;
    const requests = new Map<string, Promise<string | null>>();
    const media = Array.from(safe.querySelectorAll('img'));
    void Promise.all(media.map(async (element) => {
      const cid = cidOf(element.getAttribute('src') ?? '');
      element.removeAttribute('src');
      const reference = references.get(cid);
      if (!reference || reference.size > imageLimit) { element.remove(); return; }
      let pending = requests.get(cid);
      if (!pending) {
        if (requests.size >= 8 || reference.size > remaining) { element.remove(); return; }
        remaining -= reference.size;
        pending = readImage(reference.href, controller.signal);
      }
      requests.set(cid, pending);
      const local = await pending;
      if (local) element.setAttribute('src', local);
      else element.replaceWith(document.createTextNode(element.alt || 'Image unavailable'));
    })).then(() => {
      if (controller.signal.aborted) return;
      const content = document.createElement('div');
      content.append(safe);
      setFormatted(content.innerHTML || '<div></div>');
    });
    return () => controller.abort();
  }, [markup, images]);
  const documentSource = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src ${fontUrl.href}"><style>${style}</style><div dir="auto">${formatted}</div>`;
  return formatted ? <iframe title="Formatted email" className="html-mail" sandbox="" referrerPolicy="no-referrer" srcDoc={documentSource} />
    : <p role="status">Opening formatted message…</p>;
}
