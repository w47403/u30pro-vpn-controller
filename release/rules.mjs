// Build fixed, local rule databases. Only the build host contacts these sources.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const sources = [
  {
    name: 'cn-domains', kind: 'domain',
    url: 'https://raw.githubusercontent.com/felixonmars/dnsmasq-china-list/194d49c26c543fa77f420a084c9d8020312ab46e/accelerated-domains.china.conf',
    sha256: 'd0e5d5755e7682be8f74c44dc24ec2a6ca11f1f2734cd98dfd264e3b4152b1fe',
    mrs: 'ef9a438c2a04ce045bf8c22b4d43be5190fe7e60713c554234f126216f36a94f'
  },
  {
    name: 'cn-addresses', kind: 'ipcidr',
    url: 'https://raw.githubusercontent.com/gaoyifan/china-operator-ip/cb6031980f38fc022c47711a9a02b4020e1e52e7/china.txt',
    sha256: '62a6e2557a2d5f5dd62324ea4a391fdd20cf3574f2f418e9b6fd4685f23bad2c',
    mrs: '77b3caa2cfa82d41a5167217e4e5ff14013f8919ea2765548de4ea68582f1aed'
  }
];
const digest = data => createHash('sha256').update(data).digest('hex');

export function domainRules(text) {
  const rules = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const match = /^server=\/([a-zA-Z0-9._-]+)\/114\.114\.114\.114$/.exec(line);
    if (!match) throw Error('Unexpected domain record');
    // Single-label TLDs such as .top would route unrelated sites directly.
    // The .cn suffix is explicitly handled in config.yaml.
    if (match[1].includes('.')) rules.push('+.' + match[1]);
  }
  return rules.join('\n') + '\n';
}

async function build(mihomo, work, payload) {
  const report = [];
  for (const src of sources) {
    const response = await fetch(src.url, {redirect: 'error', signal: AbortSignal.timeout(60000)});
    if (!response.ok) throw Error('Rule download failed: ' + src.name);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (digest(bytes) !== src.sha256) throw Error('Rule source mismatch: ' + src.name);
    const text = src.kind === 'domain' ? domainRules(bytes.toString()) : bytes.toString();
    const input = path.join(work, src.name + '.txt');
    const output = path.join(payload, src.name + '.mrs');
    await writeFile(input, text);
    execFileSync(mihomo, ['convert-ruleset', src.kind, 'text', input, output], {cwd: work, timeout: 60000});
    if (digest(await readFile(output)) !== src.mrs) throw Error('Unexpected MRS output: ' + src.name);
    report.push({...src, entries: text.trim().split('\n').length});
  }
  await writeFile(path.join(work, 'rules.json'), JSON.stringify(report, null, 2) + '\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 5) throw Error('Usage: node rules.mjs MIHOMO WORK PAYLOAD');
  await build(...process.argv.slice(2).map(s => path.resolve(s)));
}
