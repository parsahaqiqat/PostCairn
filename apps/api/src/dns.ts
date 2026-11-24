import { isIP } from 'node:net';
import { Resolver } from 'node:dns/promises';
import { ApiError, deployment, pool } from './system.js';

const makeResolver = () => new Resolver({ timeout: 2000, tries: 1 });
type DomainVerification = { challenge: string; verified_at: Date | null };
export const challengeHost = (domain: string) => '_postcairn.' + domain;

export async function domainVerification(id: string) {
  const result = await pool.query<DomainVerification>('SELECT challenge,verified_at FROM domain_verifications WHERE domain_id=$1', [id]);
  return result.rows[0];
}

export async function requireVerifiedSender(address: string) {
  if (deployment().mode !== 'production') return;
  const domain = address.toLowerCase().split('@').at(-1);
  if (!(await pool.query('SELECT 1 FROM domain_verifications WHERE domain_name=$1 AND verified_at IS NOT NULL', [domain])).rowCount) {
    throw new ApiError(422, 'DOMAIN_VERIFICATION_REQUIRED', 'Verify the sender domain before enabling external submission.');
  }
}

export async function canVerify(domain: string, challenge: string) {
  const found = await makeResolver().resolveTxt(challengeHost(domain)).catch(() => []);
  return found.some((parts) => parts.join('') === challenge);
}

type RecordType = 'A' | 'AAAA' | 'MX' | 'TXT' | 'PTR';
type DnsEntry = {
  purpose: string; name: string; type: RecordType; value: string | null; priority?: number; note?: string;
};
type RecordStatus = 'planning' | 'configure' | 'matches' | 'missing' | 'different' | 'unavailable';
type CheckedEntry = DnsEntry & { status: RecordStatus; observed?: string[] };

const absoluteName = (name: string) => name.toLowerCase().replace(/\.$/, '');
const txtValue = (text: string) => [...text.matchAll(/"([^"]*)"/g)].map(([, part]) => part).join('') || text.trim();

function validDmarc(value: string) {
  const tags = value.split(';').map((part) => part.trim()).filter(Boolean);
  if (!/^v\s*=\s*DMARC1$/i.test(tags[0] ?? '')) return false;
  const policy = tags.slice(1).filter((part) => /^p\s*=/i.test(part));
  return policy.length === 1 && /^p\s*=\s*(none|quarantine|reject)$/i.test(policy[0]);
}

function dkimRecords(zoneFile: string | null) {
  const entries = [...(zoneFile ?? '').matchAll(
    /^\s*([^\s;]+\._domainkey(?:\.[^\s;]+)?)\s+(?:\d+\s+)?(?:IN\s+)?TXT\s+(\([^)]*\)|[^\r\n]+)/gim,
  )];
  return entries.flatMap(([, name, content]) => {
    const value = txtValue(content);
    return /^v=DKIM1;/i.test(value) && /(?:^|;)\s*p=\S+/.test(value)
      ? [{ name: absoluteName(name), value }] : [];
  });
}

async function observed(record: DnsEntry, resolver: Resolver) {
  switch (record.type) {
    case 'A': return resolver.resolve4(record.name);
    case 'AAAA': return resolver.resolve6(record.name);
    case 'MX': return (await resolver.resolveMx(record.name)).map(({ exchange, priority }) => `${priority} ${absoluteName(exchange)}`);
    case 'TXT': return (await resolver.resolveTxt(record.name)).map((parts) => parts.join(''));
    case 'PTR': return (await resolver.reverse(record.name)).map(absoluteName);
  }
}

async function check(record: DnsEntry, mode: 'local' | 'production', resolver: Resolver): Promise<CheckedEntry> {
  if (!record.value || (record.type === 'PTR' && !isIP(record.name))) return { ...record, status: 'configure' };
  if (mode === 'local') return { ...record, status: 'planning' };
  try {
    const live = await observed(record, resolver);
    const exact = record.type === 'MX' ? `${record.priority} ${record.value}` : record.value;
    const relevant = record.purpose === 'SPF' ? live.filter((item) => /^v=spf1\b/i.test(item))
      : record.purpose === 'DMARC' ? live.filter((item) => /^v=DMARC1\b/i.test(item))
        : live;
    const matches = record.purpose === 'DMARC' ? relevant.length === 1 && validDmarc(relevant[0])
      : relevant.includes(exact) && (record.purpose !== 'SPF' || relevant.length === 1);
    return { ...record, observed: relevant, status: matches ? 'matches' : relevant.length ? 'different' : 'missing' };
  } catch (problem) {
    const { code } = problem as NodeJS.ErrnoException;
    return { ...record, status: code === 'ENODATA' || code === 'ENOTFOUND' ? 'missing' : 'unavailable' };
  }
}

export async function inspectDns(domain: string, zoneFile: string | null, verification?: DomainVerification) {
  const settings = deployment();
  const mode = settings.mode;
  const mailHost = mode === 'local' ? 'mail.' + domain : new URL(settings.mailOrigin).hostname;
  const webHost = mode === 'local' ? 'webmail.' + domain : new URL(settings.origin).hostname;
  const ipv4 = process.env.POSTCAIRN_PUBLIC_IPV4 || '';
  const ipv6 = process.env.POSTCAIRN_PUBLIC_IPV6 || '';
  const records: DnsEntry[] = [...new Set([mailHost, webHost])].flatMap((name) => [
    { purpose: 'Server address', name, type: 'A', value: isIP(ipv4) === 4 ? ipv4 : null,
      note: 'Enter the public IPv4 address of the PostCairn server.' },
    ...(ipv6 ? [{ purpose: 'IPv6 address', name, type: 'AAAA' as const, value: isIP(ipv6) === 6 ? ipv6 : null }] : []),
  ]);
  const mx = [...(zoneFile ?? '').matchAll(/^\s*([^\s;]+)\s+(?:\d+\s+)?(?:IN\s+)?MX\s+(\d+)\s+(\S+)/gim)]
    .filter(([, name]) => absoluteName(name) === domain);
  if (mode === 'production' && mx.length) {
    for (const [, , priority, destination] of mx) {
      records.push({ purpose: 'Incoming mail', name: domain, type: 'MX', value: absoluteName(destination), priority: Number(priority) });
    }
  } else {
    records.push({ purpose: 'Incoming mail', name: domain, type: 'MX', value: mailHost, priority: 10 });
  }
  records.push(
    { purpose: 'SPF', name: domain, type: 'TXT', value: 'v=spf1 mx -all', note: 'Use this value if the MX servers are the only authorized senders. Keep one SPF record.' },
    { purpose: 'DMARC', name: '_dmarc.' + domain, type: 'TXT', value: 'v=DMARC1; p=none',
      note: 'Start by monitoring. Keep one DMARC record and move to quarantine or reject when alignment is verified.' },
    { purpose: 'Reverse DNS', name: isIP(ipv4) === 4 ? ipv4 : 'Server public IPv4', type: 'PTR', value: mailHost,
      note: 'Set the PTR record with the hosting provider that assigned the IP address.' },
  );
  if (isIP(ipv6) === 6) records.push({ purpose: 'IPv6 reverse DNS', name: ipv6, type: 'PTR', value: mailHost,
    note: 'Set the PTR record with the hosting provider that assigned the IP address.' });
  const dkim = dkimRecords(zoneFile);
  records.push(...(dkim.length ? dkim.map(({ name, value }) => ({ purpose: 'DKIM', name, type: 'TXT' as const, value }))
    : [{ purpose: 'DKIM', name: '_domainkey.' + domain, type: 'TXT' as const, value: null, note: 'PostCairn is still preparing the public signing key.' }]));
  if (verification) records.push({
    purpose: 'Domain ownership', name: challengeHost(domain), type: 'TXT', value: verification.challenge,
  });
  const resolver = makeResolver();
  const checked = await Promise.all(records.map((record) => check(record, mode, resolver)));
  return { domain, mailHost, webHost, records: checked, mode,
    owned: Boolean(verification?.verified_at), dnsPresent: checked.every(({ status }) => status === 'matches') };
}
