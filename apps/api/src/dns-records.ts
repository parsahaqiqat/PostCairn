export type DnsEntry = {
  purpose: string; name: string; type: 'A' | 'AAAA' | 'MX' | 'TXT' | 'PTR';
  value: string | null; priority?: number; note?: string;
};
export type RecordStatus = 'planning' | 'configure' | 'matches' | 'missing' | 'different' | 'review' | 'unavailable';

export const absoluteName = (name: string) => name.toLowerCase().replace(/\.$/, '');

function tags(value: string) {
  const result = new Map<string, string>();
  for (const part of value.replace(/;\s*$/, '').split(';')) {
    const pair = /^\s*([a-z][a-z\d_]*)\s*=\s*(.*?)\s*$/is.exec(part);
    if (!pair || result.has(pair[1])) return null;
    result.set(pair[1], pair[2]);
  }
  return result;
}

export function dkimRecords(domain: string, zoneFile: string | null): DnsEntry[] {
  const entries = [...(zoneFile ?? '').matchAll(
    /^[\t ]*([^\s;]+\._domainkey(?:\.[^\s;]*)?)[\t ]+(?:\d+[\t ]+)?(?:IN[\t ]+)?TXT[\t ]+(\([^)]*\)|[^\r\n]+)/gim,
  )];
  return entries.flatMap(([, owner, content]) => {
    const name = absoluteName(owner);
    const fqdn = name.endsWith('._domainkey') && !owner.endsWith('.') ? `${name}.${domain}` : name;
    const value = [...content.matchAll(/"([^"]*)"/g)].map(([, part]) => part).join('') || content.trim();
    const key = tags(value);
    if (!fqdn.endsWith(`._domainkey.${domain}`) || key?.get('v') !== 'DKIM1' || !key.get('p')) return [];
    return [{ purpose: 'DKIM', name: fqdn, type: 'TXT', value,
      note: 'Publish one TXT record for each selector. If your DNS provider splits a long value, keep all chunks in the same record.' }];
  });
}

function dkimStatus(expected: string, published: string): RecordStatus {
  const wanted = tags(expected);
  const found = tags(published);
  const version = found?.get('v');
  if (!found || (version !== undefined && (!/^\s*v\s*=/.test(published) || version !== 'DKIM1'))
    || !found.get('p') || found.get('p')?.replace(/\s/g, '') !== wanted?.get('p')?.replace(/\s/g, '')
    || (found.get('k') ?? 'rsa').toLowerCase() !== (wanted?.get('k') ?? 'rsa').toLowerCase()
    || (found.has('h') && !found.get('h')?.split(':').some((hash) => hash.trim().toLowerCase() === 'sha256'))
    || (found.has('s') && !found.get('s')?.split(':').some((service) => ['email', '*'].includes(service.trim().toLowerCase())))) {
    return 'different';
  }
  return found.get('t')?.split(':').some((flag) => flag.trim() === 'y') ? 'review' : 'matches';
}

export function checkedRecord(record: DnsEntry, values: string[]): { status: RecordStatus; observed: string[] } {
  const expected = record.value ?? '';
  const spf = record.type === 'TXT' && expected.startsWith('v=spf1 ');
  const dmarc = record.purpose === 'DMARC';
  const observed = spf ? values.filter((value) => /^v=spf1(?:\s|$)/i.test(value))
    : dmarc ? values.filter((value) => /^\s*v\s*=\s*DMARC1(?:\s*;|\s*$)/i.test(value)) : values;
  const result = (status: RecordStatus) => ({ status, observed });
  if (!observed.length) return result('missing');
  if (spf) {
    const published = observed[0].trim().toLowerCase().replace(/\s+/g, ' ');
    if (observed.length !== 1 || /(?:^| )\+?all(?: |$)/.test(published)) return result('different');
    return result(published === expected ? 'matches' : 'review');
  }
  if (dmarc) {
    const policy = tags(observed[0]);
    if (observed.length !== 1 || policy?.get('v') !== 'DMARC1') return result('different');
    const enforcement = policy.get('p');
    return result(enforcement === undefined ? 'review'
      : ['none', 'quarantine', 'reject'].includes(enforcement) ? 'matches' : 'different');
  }
  if (record.purpose === 'DKIM') return result(observed.length === 1 ? dkimStatus(expected, observed[0]) : 'different');
  if (record.type === 'MX') {
    const configured = `${record.priority} ${expected}`;
    if (!observed.includes(configured)) return result('different');
    return result(observed.some((entry) => entry !== configured && Number(entry.split(' ', 1)[0]) <= Number(record.priority))
      ? 'review' : 'matches');
  }
  const canonicalIpv6 = (address: string) => new URL(`http://[${address}]/`).hostname;
  const matches = record.type === 'AAAA' ? observed.some((address) => canonicalIpv6(address) === canonicalIpv6(expected))
    : observed.includes(expected);
  return result(matches ? 'matches' : 'different');
}
