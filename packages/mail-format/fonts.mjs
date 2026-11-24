export const fonts = {
  alexandria: { label: 'Alexandria', family: 'Alexandria, Tahoma, Arial, sans-serif' },
  arial: { label: 'Arial', family: 'Arial, Tahoma, sans-serif' },
  tahoma: { label: 'Tahoma', family: 'Tahoma, Arial, sans-serif' },
  georgia: { label: 'Georgia', family: 'Georgia, Tahoma, serif' },
  monospace: { label: 'Monospace', family: 'Consolas, "Courier New", Tahoma, monospace' },
};

export const fontNames = ['alexandria', 'arial', 'tahoma', 'georgia', 'monospace'];
export const defaultFont = 'alexandria';

export function fontName(input) {
  return typeof input === 'string' && Object.hasOwn(fonts, input) ? input : defaultFont;
}

export function fontStack(input) {
  const name = fontName(input);
  // Use double quotes in emitted HTML attributes only after escaping the value.
  return fonts[name].family;
}
