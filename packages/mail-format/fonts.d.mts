export type MailFont = 'estedad' | 'arial' | 'tahoma' | 'georgia' | 'monospace';
export const fonts: Record<MailFont, { label: string; family: string }>;
export const fontNames: readonly ['estedad', 'arial', 'tahoma', 'georgia', 'monospace'];
export const defaultFont: MailFont;
export const retiredFonts: readonly ['alexandria'];
export function fontName(input: unknown): MailFont;
export function fontStack(input: unknown): string;
