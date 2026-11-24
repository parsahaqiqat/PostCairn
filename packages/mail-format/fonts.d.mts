export type MailFont = 'alexandria' | 'arial' | 'tahoma' | 'georgia' | 'monospace';
export const fonts: Record<MailFont, { label: string; family: string }>;
export const fontNames: readonly ['alexandria', 'arial', 'tahoma', 'georgia', 'monospace'];
export const defaultFont: MailFont;
export function fontName(input: unknown): MailFont;
export function fontStack(input: unknown): string;
