// Automated accessibility scan (axe-core, WCAG 2.2 A/AA + best practices) of every main screen.
// Runs in both projects (desktop and phone).
import { test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { api, check, resetData, mentorToken, firstOpenSlot, student, signIn, trackLink } from './helpers.mjs';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

test('no accessibility violations on any screen', async ({ page, isMobile }) => {
  const at = await resetData();
  const mt = await mentorToken('9876543210');
  await signIn(page.context(), { admin: at, mentor: mt });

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
  // A booking with a long chat history: the student's own bubbles, timestamps and a scrollable log.
  {
    const phone = '98' + String(Date.now()).slice(-8);
    const made = (await api('POST', '/api/bookings', student({ mentorId: 'm1', slot: await firstOpenSlot('m1'), name: 'Ally Chat Student', phone }))).data;
    const bk = made.booking, token = made.accessToken;
    await api('POST', '/api/mentor/bookings/' + bk.id + '/action', { action: 'accept' }, mt);
    for (let i = 1; i <= 8; i++) {
      await api('POST', '/api/bookings/' + bk.id + '/msg', { token, text: 'Student message number ' + i + ' about my preparation plan.' });
      await api('POST', '/api/mentor/bookings/' + bk.id + '/msg', { text: 'Mentor reply number ' + i + '. Let us go through it in the session.' }, mt);
    }
    await page.goto(trackLink(bk.id, token));
    await page.waitForSelector('#track .msg.me');
    await scan('track with a long chat');
  }
  await page.goto('/'); await page.waitForTimeout(800);
  await page.locator('#book article button:text-is("Book")').first().click(); await scan('booking form, signed out (the sign-in gate)');
  await page.click('#research button:has-text("Submit my paper")'); await scan('sign-in dialog');
  await page.fill('[data-t="demo-email"]', 'ally.student@gmail.com');
  await Promise.all([page.waitForEvent('load'), page.click('[data-t="demo-go"]')]); await page.waitForSelector('#rs-form'); await scan('research submission form');
  await page.locator('#book article button:text-is("Book")').first().click(); await scan('booking form');
  await page.click('[data-t="acct-btn"]'); await scan('account menu');
  await page.click('[data-t="del-open"]'); await scan('delete account dialog'); await page.keyboard.press('Escape');
  await page.goto('/#my'); await scan('my bookings');

  await page.goto('/#/mentor'); await page.waitForSelector('button.row'); await scan('mentor list');
  await page.locator('button.row').first().click(); await scan('mentor booking detail');
  await page.locator('button.row', { hasText: 'Ally Chat Student' }).first().click(); await page.waitForSelector('#m-detail .msg.me'); await scan('mentor chat with a long history');
  await page.locator('button[aria-pressed]', { hasText: 'My availability' }).click(); await scan('mentor availability');

  // Inactive entries look different on the Mentors and Team tabs, so include a paused mentor and a revoked team member.
  await api('POST', '/api/admin/mentors/m12/action', { action: 'pause', reason: 'Accessibility check' }, at);
  const staff = (await api('POST', '/api/admin/team', { name: 'Ally Revoked Member', phone: '9000000188', email: 'ally.revoked@example.com', title: 'Ops', perms: ['research'] }, at)).data.id;
  await api('POST', '/api/admin/team/' + staff + '/action', { action: 'revoke' }, at);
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
