// Phone layout audit: no sideways scrolling, nothing spilling off-screen, readable text, comfortable tap targets.
import { test } from '@playwright/test';
import { check, resetData, mentorLoginUI, ADMIN, trackLink, demoToken, signInAs } from './helpers.mjs';

// Runs in the phone project at two common widths.
for (const size of [{ width: 390, height: 844 }, { width: 360, height: 740 }]) {
  test.describe(`${size.width}px`, () => {
    test.skip(({ isMobile }) => !isMobile, 'Phone layout only');
    test.use({ viewport: size });

    test(`phone layout holds at ${size.width}px`, async ({ page }) => {
      await resetData();
      await signInAs(page);   // booking and papers need a student; the signed-out header is checked in 11-live-check-fixes
      await page.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
      const W = size.width;
      const audit = async (label) => {
        const issues = await page.evaluate((W) => {
          const out = [];
          const vis = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
          const inScroller = el => { for (let a = el.parentElement; a; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if (o === 'auto' || o === 'scroll') return true; } return false; };
          if (document.documentElement.scrollWidth > W + 1) out.push('page scrolls sideways: ' + document.documentElement.scrollWidth + 'px');
          document.querySelectorAll('body *').forEach(el => {
            if (!vis(el) || el.closest('.hp') || el.closest('.demo-bar') || el.closest('svg') || el.closest('.skip') || el.classList.contains('sr-only')) return;
            const r = el.getBoundingClientRect();
            if (r.right > W + 1 && !inScroller(el) && getComputedStyle(el).position !== 'fixed') out.push(`spills off-screen: <${el.tagName.toLowerCase()} class="${el.className}"> "${(el.innerText || '').slice(0, 30)}"`);
            const fs = parseFloat(getComputedStyle(el).fontSize);
            if ([...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && fs < 12) out.push(`tiny text ${fs}px: "${el.innerText.slice(0, 30)}"`);
            if (el.matches('button, a.btn, a.btn-ghost, a.cbtn, input:not([type=checkbox]):not([type=radio]), select, textarea') && !inScroller(el) && r.height < 32) out.push(`small tap target ${Math.round(r.width)}x${Math.round(r.height)}: "${(el.innerText || el.placeholder || el.tagName).slice(0, 30)}"`);
          });
          return [...new Set(out)];
        }, W);
        check(`${W}px ${label}: layout OK`, issues.length === 0, issues.join(' | '));
      };

      await page.goto('/'); await page.waitForTimeout(1200); await audit('home');
      await page.click('.mentor-btn'); await page.waitForTimeout(400); await audit('career paths');
      await page.click('#research button:has-text("Submit my paper")'); await page.waitForTimeout(500); await audit('research form');
      await page.fill('#q', 'How should I prepare for my first moot court competition memorial?'); await page.click('#ask button.btn'); await page.waitForSelector('[data-t="ai-card"]'); await audit('AI answer');
      await page.locator('.b-tabs button', { hasText: 'Judiciary' }).click(); await page.locator('#book article button:text-is("Book")').first().click(); await page.waitForTimeout(800); await audit('booking form');
      await page.goto(trackLink('BK-2001', demoToken('BK-2001'))); await page.waitForSelector('[data-t="trk-res"]'); await audit('track and "something else"');

      await mentorLoginUI(page, 'Vikram'); await audit('mentor list');
      await page.locator('.row').first().click(); await page.waitForTimeout(400); await audit('mentor detail');
      await page.click('button:has-text("Can\'t make it")').catch(() => {}); await page.waitForTimeout(300); await audit('mentor decline');
      await page.click('button[aria-pressed]:has-text("My availability")'); await page.waitForTimeout(300); await audit('mentor availability');
      await Promise.all([page.waitForEvent('load'), page.click('button:has-text("Log out")')]);   // Log out ends with a fresh page

      await page.goto('/#/admin'); await page.waitForSelector('input[type=email]'); await audit('admin login');
      await page.fill('input[type=email]', ADMIN.email); await page.fill('input[type=password]', ADMIN.password); await page.click('main button:has-text("Log in")'); await page.waitForSelector('[data-tab]');
      for (const t of ['bookings', 'tx', 'research', 'feedback', 'payouts', 'requests', 'alerts', 'mentors', 'team', 'settings']) { await page.click(`[data-tab="${t}"]`); await page.waitForTimeout(300); await audit('admin ' + t); }
      await page.click('[data-tab="bookings"]'); await page.locator('.m-card .m-open').first().click(); await page.waitForTimeout(400); await audit('admin booking sheet'); await page.click('.sheet-back');
      await page.click('[data-tab="research"]'); await page.locator('[data-rs]').first().click(); await page.waitForTimeout(400); await audit('admin research dialog'); await page.click('.modal .sheet-back');
      await page.click('[data-tab="mentors"]'); await page.click('[data-t="add-mentor"]'); await page.waitForTimeout(300); await audit('admin mentor form'); await page.click('.modal .sheet-back');
      await page.click('[data-tab="team"]'); await page.click('[data-t="add-team"]'); await page.waitForTimeout(300); await audit('admin team form'); await page.click('.modal .sheet-back');
    });
  });
}
