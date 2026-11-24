import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkedRecord, dkimRecords } from '../apps/api/src/dns-records.ts';

test('reviews custom SPF and flags duplicate or permissive policies', () => {
  const record = { purpose: 'SMTP hostname SPF', type: 'TXT', value: 'v=spf1 a -all' };
  assert.equal(checkedRecord(record, ['verification=other', 'v=spf1 a -all']).status, 'matches');
  assert.equal(checkedRecord(record, ['v=spf1 ip4:192.0.2.2 -all']).status, 'review');
  assert.equal(checkedRecord(record, ['v=spf1 a -all', 'v=spf1 +all']).status, 'different');
  assert.equal(checkedRecord(record, ['v=spf1 all']).status, 'different');
});

test('recognizes explicit DMARC policies and rejects duplicate policies', () => {
  const record = { purpose: 'DMARC', type: 'TXT', value: 'v=DMARC1; p=none' };
  assert.equal(checkedRecord(record, ['v=DMARC1; p=reject; rua=mailto:reports@example.test']).status, 'matches');
  assert.equal(checkedRecord(record, ['v=DMARC1; p=none; p=reject']).status, 'different');
  assert.equal(checkedRecord(record, ['v=DMARC1; p=none', 'v=DMARC1; p=reject']).status, 'different');
  assert.equal(checkedRecord(record, ['v=DMARC1; rua=mailto:reports@example.test']).status, 'review');
});

test('keeps folded DKIM keys together and checks the key and signing algorithm', () => {
  const [record] = dkimRecords('example.test', `selector._domainkey IN TXT (
    "v=DKIM1; k=rsa; h=sha256; p=eGFt"
    "cGxl"
  )
  unrelated._domainkey.other.test. IN TXT "v=DKIM1; p=eGFtcGxl"`);
  assert.equal(record.name, 'selector._domainkey.example.test');
  assert.equal(record.value, 'v=DKIM1; k=rsa; h=sha256; p=eGFtcGxl');
  assert.equal(checkedRecord(record, ['v=DKIM1;   p=eGFtcGxl; k=rsa']).status, 'matches');
  assert.equal(checkedRecord(record, ['v=DKIM1; p=eGFtcGxl; h=sha1']).status, 'different');
  assert.equal(checkedRecord(record, ['v=DKIM1; p=']).status, 'different');
  assert.equal(checkedRecord(record, [record.value, record.value]).status, 'different');
});

test('normalizes IPv6 and flags MX records that can bypass PostCairn', () => {
  const address = { purpose: 'IPv6 address', type: 'AAAA', value: '2001:0DB8:0:0:0:0:0:1' };
  assert.equal(checkedRecord(address, ['2001:db8::1']).status, 'matches');
  const mx = { purpose: 'Incoming mail', type: 'MX', priority: 10, value: 'mail.example.test' };
  assert.equal(checkedRecord(mx, ['5 old.example.test', '10 mail.example.test']).status, 'review');
  assert.equal(checkedRecord(mx, ['20 backup.example.test', '10 mail.example.test']).status, 'matches');
});
