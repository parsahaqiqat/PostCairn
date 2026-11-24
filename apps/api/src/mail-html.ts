import { defaultTreeAdapter, parseFragment, serialize, type DefaultTreeAdapterMap } from 'parse5';

const safeTags = new Set(['a', 'p', 'div', 'span', 'br', 'hr', 'blockquote', 'pre', 'code', 'b', 'strong', 'i', 'em', 'u',
  'li', 'ol', 'ul', 'table', 'thead', 'tr', 'td', 'th', 'tbody', 'h1', 'h2', 'h3', 'bdi']);

export function mailHtml(input: string) {
  const fragment = parseFragment(input);
  function filter(parent: DefaultTreeAdapterMap['parentNode'], depth: number) {
    if (depth === 32) { parent.childNodes = []; return; }
    parent.childNodes = parent.childNodes.filter((node) => {
      if (defaultTreeAdapter.isTextNode(node)) return true;
      if (!defaultTreeAdapter.isElementNode(node) || node.namespaceURI !== 'http://www.w3.org/1999/xhtml' || !safeTags.has(node.tagName)) return false;
      node.attrs = node.attrs.filter(({ name, value }) => {
        if (name === 'dir') return /^(ltr|rtl|auto)$/.test(value);
        if (name === 'align') return /^(left|center|right)$/.test(value);
        if (name !== 'href' || node.tagName !== 'a') return false;
        try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password; }
        catch { return false; }
      });
      filter(node, depth + 1);
      return true;
    });
  }
  filter(fragment, 0);
  return serialize(fragment);
}
