// Branding: Legiloom Academia name, tagline and logo on every screen; the old name never appears.
// Runs in both projects (desktop and phone).
import { test } from '@playwright/test';
import { check, adminToken, mentorToken, watchErrors, signIn } from './helpers.mjs';

const NAME = 'Legiloom Academia';
const TAGLINE = 'Every aspiration deserves a direction';

test('name, tagline and logo everywhere; no old name', async ({ page, request, isMobile }) => {
  const errs = watchErrors(page);
  const at = await adminToken(); const mt = await mentorToken('9876543210');
  await signIn(page.context(), { admin: at, mentor: mt });

  const logosLoaded = () => page.evaluate(() => [...document.querySelectorAll('img.brand-logo')].filter(i => i.offsetParent).map(i => ({ src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0, w: i.width, h: i.height })));
  const noOldName = async (where) => check(`${where}: old name never shown`, !/nyay\s?path/i.test(await page.evaluate(() => document.body.innerText + document.title)));

  await page.goto('/'); await page.waitForTimeout(900);
  check('page title has the name and tagline', (await page.title()) === `${NAME} · ${TAGLINE}`, await page.title());
  check('meta description mentions the name', /Legiloom Academia/.test(await page.getAttribute('meta[name="description"]', 'content')));
  const header = await page.textContent('header');
  check('header shows the name', header.includes(NAME), header);
  check('header shows the tagline', header.includes(TAGLINE), header);
  check('footer shows the name and tagline', (await page.textContent('footer')).includes(NAME) && (await page.textContent('footer')).includes(TAGLINE));
  let logos = await logosLoaded();
  check('header and footer logos load', logos.length >= 2 && logos.every(l => l.ok), logos);
  check('footer uses the light logo on the dark background', logos.some(l => /logo-light\.png/.test(l.src)), logos);
  for (const path of ['/logo.png', '/logo-light.png', '/favicon.png', '/apple-touch-icon.png']) {
    const r = await request.get(path);
    check(`${path} is served as an image`, r.ok() && /image\/png/.test(r.headers()['content-type'] || ''), r.status());
  }
  check('favicon points to the logo icon', (await page.getAttribute('link[rel="icon"]', 'href')) === '/favicon.png');
  const hero = await page.evaluate(() => { const i = document.querySelector('.hero-card .hc-photo'); return { loaded: !!(i && i.complete && i.naturalWidth > 0), chips: [...document.querySelectorAll('.hc-chips li')].map(l => l.textContent.trim()), bubble: (document.querySelector('.hc-bubble') || {}).textContent }; });
  check('hero mentor photo loads', hero.loaded, hero);
  check('hero shows the three feature chips and the mentor bubble', hero.chips.length === 3 && /Hi! I'm your mentor/.test(hero.bubble || ''), hero);
  await noOldName('student site');

  await page.goto('/#/mentor'); await page.waitForSelector('button.row');
  logos = await logosLoaded();
  check('mentor portal logo loads', logos.length >= 1 && logos.every(l => l.ok), logos);
  await noOldName('mentor portal');

  await page.goto('/#/admin'); await page.waitForSelector('[data-tab]');
  logos = await logosLoaded();
  check('admin logo loads', logos.length >= 1 && logos.every(l => l.ok), logos);
  const brandBox = await page.locator('.a-brand').evaluate(e => ({ text: e.innerText, cut: e.scrollWidth > e.clientWidth + 1 }));
  check('admin header label is not cut off', !brandBox.cut, brandBox);
  check(isMobile ? 'phone admin header shows "Admin" next to the logo' : 'admin header shows the full name', isMobile ? brandBox.text.trim() === 'Admin' : brandBox.text.includes(NAME), brandBox.text);
  await noOldName('admin');

  check('no page errors', errs.length === 0, errs);
});

test('the name shows in capitals in the header and footer; the tagline and the title do not change; the header keeps its shape', async ({ page, isMobile }) => {
  for (const width of isMobile ? [390, 360] : [1280]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/'); await page.waitForSelector('[data-t="sign-up"]'); await page.evaluate(() => document.fonts.ready);
    for (const where of ['header', 'footer']) {
      const s = await page.locator(where + ' .brand-text').first().evaluate(e => { const d = e.querySelector('.disp'), c = getComputedStyle(d), t = getComputedStyle(e.querySelector('.brand-tag')); return { shown: d.innerText, text: d.textContent, gap: parseFloat(c.letterSpacing) / parseFloat(c.fontSize), tag: e.querySelector('.brand-tag').innerText, tagCase: t.textTransform, lines: d.getBoundingClientRect().height / parseFloat(c.lineHeight) }; });
      check(`${width}px ${where}: shown as LEGILOOM ACADEMIA, text unchanged`, s.shown === 'LEGILOOM ACADEMIA' && s.text === NAME, s);
      check(`${width}px ${where}: letter spacing about .04em`, Math.abs(s.gap - 0.04) < 0.005, s);
      check(`${width}px ${where}: tagline unchanged`, s.tag === TAGLINE && s.tagCase === 'none', s);
      check(`${width}px ${where}: one line`, s.lines < 1.5, s);
    }
    const [menu, brand, log, up] = await Promise.all(['[data-t="menu-btn"]', 'header .brand-link', '[data-t="log-in"]', '[data-t="sign-up"]'].map(q => page.locator(q).boundingBox()));
    check(`${width}px: Log in and Sign up share a row`, Math.abs(log.y - up.y) < 1, { log, up });
    if (isMobile) check(`${width}px: the menu button stays beside the name`, menu.y < brand.y + brand.height && menu.x >= brand.x + brand.width, { menu, brand });
    check(`${width}px: no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    check(`${width}px: tab title unchanged`, (await page.title()) === `${NAME} · ${TAGLINE}`);
  }
});
