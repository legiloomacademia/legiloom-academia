// The GitHub Actions workflows: only staging is ever deployed, only from main, after the tests.
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { onlyDesktop } from './helpers.mjs';

onlyDesktop(test);

const dir = '.github/workflows';
const files = fs.readdirSync(dir).map(f => fs.readFileSync(dir + '/' + f, 'utf8'));
const all = files.join('\n');

test('the only deploy goes to staging', () => {
  expect(all.match(/pages deploy/g)).toHaveLength(1);
  expect([...all.matchAll(/--project-name[= ]+(\S+)/g)].map(m => m[1])).toEqual(['legiloom-staging']);
  expect(all).not.toMatch(/wrangler (d1|secret|pages secret)|mentor-demo|DEMO_MODE/);
  expect(all).not.toMatch(/pages publish|wrangler(@\S+)? +(deploy|publish|versions)|wrangler-action/);
  expect(all).toMatch(/run: .*pages deploy .*--branch main(?=\s|$)/m);
});
test('staging deploys only from a push to main, after the tests', () => {
  const y = fs.readFileSync(dir + '/deploy-staging.yml', 'utf8');
  expect(y).toMatch(/^on:\n  push:\n    branches: \[main\]\n/m);
  // The whole block, up to the next top-level key: no other trigger or filter.
  expect(y.match(/^on:[\s\S]*?(?=^[^\s#])/m)[0].trimEnd()).toBe('on:\n  push:\n    branches: [main]');
  expect(y).not.toMatch(/pull_request|workflow_dispatch|schedule:|release/);
  expect(y).toMatch(/needs: test/);
});
test('the Cloudflare secrets reach the deploy step only', () => {
  for (const n of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'])
    expect(all.match(new RegExp('secrets\\.' + n, 'g'))).toHaveLength(1);
  // Each step is cut at the first line indented less than its keys, so job-level `env:` is not part of it.
  const step = fs.readFileSync(dir + '/deploy-staging.yml', 'utf8').split(/^ {6}- /m).slice(1)
    .map(s => ('        ' + s).split(/^(?= {0,7}\S)/m)[0])
    .find(s => /^ {8}run: .*pages deploy/m.test(s));
  const env = step?.match(/^ {8}env:\n((?: {10}.*\n)+)/m)?.[1];
  for (const n of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'])
    expect(env).toMatch(new RegExp('^ {10}' + n + ': \\$\\{\\{ secrets\\.' + n + ' \\}\\}$', 'm'));
});
