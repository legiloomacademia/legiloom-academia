// Automated accessibility scan (axe-core, WCAG 2.2 A/AA + best practices) of every main screen.
// Runs in both projects (desktop and phone).
import { test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { check, resetData, mentorToken } from './helpers.mjs';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

test('no accessibility violations on any screen', async ({ page, isMobile }) => {
  const at = await resetData();
  const mt = await mentorToken('9876543210');
  await page.addInitScript(([a, m]) => { localStorage.setItem('mb_atoken', a); localStorage.setItem('mb_mtoken', m); localStorage.setItem('mb_mname', 'Adv. Meera Kulkarni'); }, [at, mt]);

  const scan = async (name) => {
    await page.waitForTimeout(900);
    const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    const summary = r.violations.map(v => `${v.id} (${v.nodes.length}): ${v.help} | ${v.nodes.slice(0, 2).map(n => n.target.join(' ')).join(' ; ')}`);
    check(`${name}: no accessibility violations`, r.violations.length === 0, summary.join(' || '));
  };

  await page.goto('/'); await scan('home');
  await page.goto('/#ask'); await scan('AI guide');
  await page.goto('/#research'); await scan('research');
  await page.goto('/#track'); await scan('track');
  await page.goto('/'); await page.waitForTimeout(800);
  await page.locator('#book article button:text-is("Book")').first().click(); await scan('booking form');
  await page.click('#research button:has-text("Submit my paper")'); await scan('research submission form');

  await page.goto('/#/mentor'); await page.waitForSelector('button.row'); await scan('mentor list');
  await page.locator('button.row').first().click(); await scan('mentor booking detail');
  await page.locator('button[aria-pressed]', { hasText: 'My availability' }).click(); await scan('mentor availability');

  await page.goto('/#/admin'); await page.waitForSelector('[data-tab]');
  for (const t of ['bookings', 'tx', 'research', 'feedback', 'payouts', 'requests', 'alerts', 'mentors', 'team', 'settings']) {
    await page.click(`[data-tab="${t}"]`); await scan('admin ' + t);
  }
  await page.click('[data-tab="bookings"]'); await page.waitForTimeout(300);
  if (isMobile) { await page.locator('.m-card .m-open').first().click(); await scan('admin booking sheet'); await page.click('.sheet-back'); }
  else { await page.locator('.a-main tbody tr').first().click(); await scan('admin booking details'); }
  await page.click('[data-tab="mentors"]'); await page.click('[data-t="add-mentor"]'); await page.waitForSelector('.modal'); await scan('admin mentor form');
  await page.keyboard.press('Escape');
  await page.click('[data-tab="research"]'); await page.locator('[data-rs]').first().click(); await page.waitForSelector('.modal'); await scan('admin research dialog');
});
