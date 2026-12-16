import { z } from 'zod';
import { fontName, fontNames, retiredFonts } from '../../../packages/mail-format/fonts.mjs';

// A font from a client. A browser tab opened before an update may still send a retired name; it becomes the default font.
export const mailFont = z.enum([...fontNames, ...retiredFonts]).transform(fontName);
