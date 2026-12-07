#!/usr/bin/env node
// Verifies a KnowledgeBridge signed audit export offline (Node 18+, no packages).
// Usage: node verify-audit-export.mjs <export.jsonl> [trusted public key, base64]
// Checks every line's hash chain, the entry count and the Ed25519 signature. Pass the public key the administrators
// gave you (GET /api/admin/audit/signing-key) so that a file re-signed with some other key is refused.
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const [file, trusted] = process.argv.slice(2);
if (!file) {
  process.stderr.write('Usage: node verify-audit-export.mjs <export.jsonl> [trusted public key, base64]\n');
  process.exit(2);
}

function fail(reason) {
  process.stderr.write('NOT VALID: ' + reason + '\n');
  process.exit(1);
}

const lines = (await readFile(file, 'utf8'))
  .split('\n')
  .filter((line) => line.trim() !== '');
const footer = JSON.parse(lines.pop() ?? '{}');
if (footer.type !== 'signature' || footer.version !== 1) fail('the last line is not a version 1 signature');
let previous = '0'.repeat(64);
lines.forEach((text, index) => {
  const line = JSON.parse(text);
  if (line.prev !== previous) fail(`line ${index + 1} does not follow the line before it`);
  const hash = createHash('sha256').update(previous + line.entry, 'utf8').digest('hex');
  if (hash !== line.hash) fail(`line ${index + 1} was changed`);
  previous = hash;
});
if (lines.length !== footer.count) fail(`the file has ${lines.length} entries but was signed for ${footer.count}`);
if (previous !== footer.lastHash) fail('the last hash does not match the signature');
if (trusted && trusted.trim() !== footer.publicKey) fail('it was signed with a different key than the one you trust');
const key = createPublicKey({ key: Buffer.from(footer.publicKey, 'base64'), format: 'der', type: 'spki' });
const signed = `knowledgebridge-audit-v1|${footer.from}|${footer.to}|${footer.count}|${footer.lastHash}`;
if (!verify(null, Buffer.from(signed, 'utf8'), key, Buffer.from(footer.signature, 'base64'))) {
  fail('the signature is not valid');
}
process.stdout.write(
  `OK: ${footer.count} entries from ${footer.from} to ${footer.to}; chain intact; signature valid` +
    (trusted ? ' with the trusted key.\n' : ' (pass the trusted key to check who signed).\n'),
);
