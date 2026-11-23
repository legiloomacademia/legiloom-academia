// Keyboard use and motion: skip link, dialogs, focus, pointer cursor, hero animation.
import { test } from '@playwright/test';
import { check as T, adminToken, watchErrors } from './helpers.mjs';

test.describe('desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop checks');

  test('keyboard and motion on desktop', async ({ page }) => {
    const errs = watchErrors(page);
    const at = await adminToken();
    await page.addInitScript(a => localStorage.setItem('mb_atoken', a), at);
    await page.goto('/'); await page.waitForSelector('.hc-photo');
    // the hero intro (photo, bubble, chips) plays once, in about 1.5 seconds
    const runningAtStart = await page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length);
    T('hero animates on load', runningAtStart > 0, runningAtStart);
    await page.waitForTimeout(800);

    await page.keyboard.press('Tab');
    T('first Tab lands on a visible skip link', await page.evaluate(() => document.activeElement.classList.contains('skip') && document.activeElement.getBoundingClientRect().top >= 0));
    await page.keyboard.press('Enter'); await page.waitForTimeout(300);
    T('skip link goes to the main content', await page.evaluate(() => location.hash === '#main'));

    await page.waitForTimeout(9000);
    const still = await page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').map(a => (a.effect && a.effect.target && (a.effect.target.getAttribute('class') || a.effect.target.tagName)) || '?'));
    T('no animation still running after 9 seconds', still.length === 0, still);

    await page.goto('/#/admin'); await page.waitForSelector('.a-tabs .pill');
    await page.locator('.a-tabs .pill', { hasText: /Mentors/ }).first().click(); await page.waitForTimeout(400);
    await page.focus('[data-t="add-mentor"]'); await page.keyboard.press('Enter'); await page.waitForSelector('.modal'); await page.waitForTimeout(200);
    T('dialog has an accessible name', await page.evaluate(() => { const d = document.querySelector('.modal'); const id = d.getAttribute('aria-labelledby'); return !!(id && document.getElementById(id) && document.getElementById(id).textContent.trim()); }));
    T('focus moves into the dialog', await page.evaluate(() => !!document.activeElement.closest('.modal')));
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    T('Escape closes the dialog', !(await page.$('.modal')));
    T('focus returns to the button that opened it', await page.evaluate(() => document.activeElement && document.activeElement.dataset.t === 'add-mentor'));
    T('section buttons expose which one is selected', await page.evaluate(() => [...document.querySelectorAll('.a-tabs .pill')].filter(b => b.getAttribute('aria-pressed') === 'true').length === 1));
    T('every visible control shows the pointer cursor', await page.evaluate(() => [...document.querySelectorAll('button:not(:disabled), a[href]')].filter(e => e.offsetParent).every(e => getComputedStyle(e).cursor === 'pointer')));
    T('no page errors', errs.length === 0, errs);
  });
});

test.describe('phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'Phone checks');

  test('keyboard on phone admin cards', async ({ page }) => {
    const errs = watchErrors(page);
    const at = await adminToken();
    await page.addInitScript(a => localStorage.setItem('mb_atoken', a), at);
    await page.goto('/#/admin'); await page.waitForSelector('.m-card .m-open');
    await page.focus('.m-card .m-open'); await page.keyboard.press('Enter'); await page.waitForTimeout(600);
    T('booking card opens from the keyboard', await page.isVisible('.sheet'));
    await page.keyboard.press('Escape'); await page.waitForTimeout(500);
    T('Escape closes the booking sheet', !(await page.isVisible('.sheet').catch(() => false)));
    T('no page errors', errs.length === 0, errs);
  });
});
