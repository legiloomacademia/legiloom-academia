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
});
test('staging deploys only from a push to main, after the tests', () => {
  const y = fs.readFileSync(dir + '/deploy-staging.yml', 'utf8');
  expect(y).toMatch(/^on:\n  push:\n    branches: \[main\]\n/m);
  expect(y).not.toMatch(/pull_request|workflow_dispatch|schedule:|release/);
  expect(y).toMatch(/needs: test/);
});
test('the Cloudflare secrets reach the deploy step only', () => {
  for (const n of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'])
    expect(all.match(new RegExp('secrets\\.' + n, 'g'))).toHaveLength(1);
});
