import { defaultFont, fontName, fontNames, fonts, type MailFont } from '../../../packages/mail-format/fonts.mjs';

export function MailFontSelect({ label, value, onChange }: { label: string; value?: MailFont; onChange: (font: MailFont) => void }) {
  return <label className="mail-font-picker">{label}
    <select value={value ?? defaultFont} onChange={(event) => onChange(fontName(event.target.value))}>
      {fontNames.map((font) => <option key={font} value={font}>{fonts[font].label}</option>)}
    </select>
  </label>;
}
