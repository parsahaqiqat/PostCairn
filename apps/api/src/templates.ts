import { z } from 'zod';
import { defaultFont, fontName } from '../../../packages/mail-format/fonts.mjs';
import { mailFont } from './mail-font.js';
import { pool, unseal } from './system.js';

export const templateInput = z.object({
  title: z.string().trim().min(1).max(100), subject: z.string().max(500).regex(/^[^\r\n]*$/),
  body: z.string().min(1).max(16000), direction: z.enum(['auto', 'ltr', 'rtl']), alignment: z.enum(['start', 'left', 'right']),
  font: mailFont.default(defaultFont),
}).strict();
export type TemplateInput = z.infer<typeof templateInput>;
type StoredTemplate = { id: string; scope: string; sealed_template: string; revision: number };
export const templateContext = (id: string, scope: string) => `template:${scope}:${id}`;

export async function listTemplates(scopes: string[]) {
  const { rows } = await pool.query<StoredTemplate>(`SELECT id,scope,sealed_template,revision FROM message_templates
    WHERE scope=ANY($1) ORDER BY updated_at DESC,id LIMIT 100`, [scopes]);
  return rows.map(({ id, scope, revision, sealed_template }) => {
    const template = unseal<TemplateInput>(sealed_template, templateContext(id, scope));
    return { id, scope, revision, ...template, font: fontName(template.font) };
  });
}
