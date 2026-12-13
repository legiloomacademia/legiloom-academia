// Fixes from the live checks: phone menu, tap sizes, demo bar, new criminal law names.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { api, check, watchErrors } from './helpers.mjs';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

test.describe('phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'Phone checks');

  for (const width of [390, 360]) {
    test(`phone menu, tap sizes and demo bar at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 780 });
      const errs = watchErrors(page);
      await page.goto('/'); await page.waitForTimeout(1200);
      const btn = page.locator('[data-t="menu-btn"]');

      // the menu button
      check('menu button is visible', await btn.isVisible());
      check('menu button is a real button named "Menu"', await btn.evaluate(b => b.tagName === 'BUTTON' && b.getAttribute('aria-label') === 'Menu' && b.getAttribute('aria-controls') === 'main-menu'));
      check('menu starts closed (aria-expanded=false, links hidden)', (await btn.getAttribute('aria-expanded')) === 'false' && !(await page.locator('#main-menu').isVisible()));
      const bb = await btn.boundingBox();
      check('menu button is at least 44x44', bb.width >= 44 && bb.height >= 44, bb);
      check('"Log in" and "Sign up" stay visible next to it', await page.locator('[data-t="log-in"]').isVisible() && await page.locator('[data-t="sign-up"]').isVisible());
      const lb = await page.locator('[data-t="log-in"]').boundingBox(), sb = await page.locator('[data-t="sign-up"]').boundingBox();
      check('"Log in" and "Sign up" are at least 44px tall and inside the screen', lb.height >= 44 && sb.height >= 44 && sb.x + sb.width <= width + 1, [lb, sb]);

      // open with the keyboard, close with Esc, focus returns
      await btn.focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(200);
      check('Enter opens the menu (aria-expanded=true)', (await btn.getAttribute('aria-expanded')) === 'true' && await page.locator('#main-menu').isVisible());
      const links = page.locator('#main-menu a');
      check('menu has the five section links and the staff login', (await links.allInnerTexts()).map(t => t.trim()).join('|') === 'Research & Publication|Ask AI|Book my mentor|Track|About|Mentor / Team login', await links.allInnerTexts());
      const heights = await links.evaluateAll(as => as.map(a => Math.round(a.getBoundingClientRect().height)));
      check('every menu link is at least 44px tall', heights.every(h => h >= 44), heights);
      check('no sideways scroll with the menu open', await page.evaluate(W => document.documentElement.scrollWidth <= W + 1, width));
      await page.keyboard.press('Tab');
      check('Tab moves from the button into the menu links', await page.evaluate(() => !!document.activeElement.closest('#main-menu')));
      const axeOpen = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      check('no accessibility violations with the menu open', axeOpen.violations.length === 0, axeOpen.violations.map(v => v.id + ' ' + v.nodes.map(n => n.target.join(' ')).join(', ')).join(' | '));
      await page.keyboard.press('Escape'); await page.waitForTimeout(200);
      check('Esc closes the menu', (await btn.getAttribute('aria-expanded')) === 'false' && !(await page.locator('#main-menu').isVisible()));
      check('focus returns to the menu button', await page.evaluate(() => document.activeElement && document.activeElement.dataset.t === 'menu-btn'));

      // tapping a link closes the menu and goes to the section
      for (const [label, id] of [['Track', 'track'], ['Research & Publication', 'research'], ['Ask AI', 'ask'], ['Book my mentor', 'book'], ['About', 'about']]) {
        await btn.click(); await page.waitForTimeout(150);
        await page.locator('#main-menu a', { hasText: label }).click(); await page.waitForTimeout(900);
        const top = await page.evaluate(i => Math.round(document.getElementById(i).getBoundingClientRect().top), id);
        check(`"${label}" closes the menu and scrolls to #${id}`, (await btn.getAttribute('aria-expanded')) === 'false' && top >= -5 && top < 200, { top });
      }
      // tapping outside closes it
      await page.evaluate(() => window.scrollTo(0, 0)); await btn.click(); await page.waitForTimeout(150);
      await page.mouse.click(width / 2, 600); await page.waitForTimeout(200);
      check('tapping outside closes the menu', (await btn.getAttribute('aria-expanded')) === 'false');

      // tap sizes on the home page with both forms open (the hidden bot-trap fields are excluded)
      await page.goto('/'); await page.waitForTimeout(1000);
      await page.locator('#book article button:text-is("Book")').first().click(); await page.waitForTimeout(400);
      await page.click('#research button:has-text("Submit my paper")'); await page.waitForTimeout(400);
      const small = await page.evaluate(() => [...document.querySelectorAll('a[href], button, select, input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea')]
        .filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('.hp') && !e.classList.contains('skip') && !e.classList.contains('sr-only'); })
        .filter(e => !(e.tagName === 'A' && getComputedStyle(e).display === 'inline' && e.parentElement && e.parentElement.textContent.trim().length > e.textContent.trim().length + 20))
        .map(e => ({ t: (e.innerText || e.getAttribute('aria-label') || e.placeholder || e.tagName).trim().slice(0, 30), h: Math.round(e.getBoundingClientRect().height) }))
        .filter(x => x.h < 44));
      check('every link and button on the home page is at least 44px tall', small.length === 0, small);
      const footerAdmin = await page.locator('footer a', { hasText: 'Admin' }).boundingBox();
      check('footer Admin link is at least 44x44', footerAdmin.width >= 44 && footerAdmin.height >= 44, footerAdmin);
      const brand = await page.locator('header a[href="#top"]').boundingBox();
      check('header logo link is at least 44px tall', brand.height >= 44, brand);

      // demo bar: 44px items, 12px text, one tidy line, footer kept clear
      const bar = await page.evaluate(() => { const b = document.querySelector('.demo-bar').getBoundingClientRect(); const items = [...document.querySelectorAll('.demo-bar a, .demo-bar label')]; return { h: Math.round(b.height), items: items.map(e => Math.round(e.getBoundingClientRect().height)), fonts: items.map(e => parseFloat(getComputedStyle(e).fontSize)) }; });
      check('demo bar items are at least 44px tall', bar.items.every(h => h >= 44), bar);
      check('demo bar text is at least 12px', bar.fonts.every(f => f >= 12), bar);
      check('demo bar stays on one line', bar.h <= 60, bar);
      // Linux Chromium sets text a few px wider than macOS, so one line here needs spare room, not 4px (CI measured 11px at 360px).
      const slack = await page.evaluate(() => { const b = document.querySelector('.demo-bar'), s = getComputedStyle(b), k = [...b.children]; return Math.round(b.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) - parseFloat(s.columnGap || 0) * (k.length - 1) - k.reduce((w, e) => { const m = getComputedStyle(e); return w + e.getBoundingClientRect().width + parseFloat(m.marginLeft) + parseFloat(m.marginRight); }, 0)); });
      check('demo bar has at least 8px spare width on one line', slack >= 8, { slack });
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(300);
      const covered = await page.evaluate(() => { const b = document.querySelector('.demo-bar').getBoundingClientRect(); return [...document.querySelectorAll('footer .wrap > *')].filter(e => { const r = e.getBoundingClientRect(); return r.bottom > b.top && r.right > b.left && r.left < b.right; }).length; });
      check('demo bar does not cover the footer at the bottom of the page', covered === 0, covered);
      check('no page errors', errs.length === 0, errs);
    });
  }
});

test.describe('desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop checks');

  test('desktop header unchanged; no FREE badges; guide uses the new law names', async ({ page }) => {
    await page.goto('/'); await page.waitForTimeout(800);
    check('no menu button on desktop', !(await page.locator('[data-t="menu-btn"]').isVisible()));
    const nav = await page.locator('header nav').evaluate(n => [...n.querySelectorAll('a')].filter(a => a.getBoundingClientRect().width > 0).map(a => a.textContent.trim()));
    check('desktop header shows the five links, in order', nav.join('|') === 'Research & Publication|Ask AI|Book my mentor|Track|About', nav);
    check('then Log in, Sign up and the small staff login', await page.locator('[data-t="log-in"]').isVisible() && await page.locator('[data-t="sign-up"]').isVisible() && await page.locator('header .staff-link', { hasText: 'Mentor / Team login' }).isVisible());
    const tops = await page.locator('header nav a').evaluateAll(as => [...new Set(as.filter(a => a.getBoundingClientRect().width > 0).map(a => Math.round(a.getBoundingClientRect().top + a.getBoundingClientRect().height / 2)))]);
    check('desktop links sit on one row', tops.length === 1, tops);

    // every session is paid, so no badge says otherwise
    await page.click('.mentor-btn'); await page.waitForTimeout(500);
    check('no FREE badge on the paths or the booking chips', !/free/i.test(await page.textContent('#paths') + await page.textContent('.b-tabs')));
    const axe = await new AxeBuilder({ page }).withTags(TAGS).include('#paths').include('#book').analyze();
    check('career paths and booking chips: no accessibility violations', axe.violations.length === 0, axe.violations.map(v => v.id).join(', '));

    // AI guide: built-in answer (used when Gemini is not configured) uses BNS, BNSS, BSA
    const g = (await api('POST', '/api/guide', { q: 'How should a 3rd-year LLB student prepare for state judiciary exams?' })).data;
    const text = [g.summary, ...(g.steps || []), g.mentor].join(' ');
    check('guide answer is about judiciary', g.category === 'judiciary', g.category);
    check('guide answer names BNS, BNSS and BSA', /\bBNS\b/.test(text) && /\bBNSS\b/.test(text) && /\bBSA\b/.test(text), text);
    check('guide never presents IPC, CrPC or the Evidence Act as current', !/(IPC|CrPC|Evidence Act)(?![^.]*replaced)/.test(text.replace(/replaced the IPC, CrPC and Evidence Act/g, 'replaced')), text);
    expect(true).toBe(true);
  });
});
