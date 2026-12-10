// Asks the site to send the emails that are due. Pages Functions cannot run on a schedule, so this small Worker does (README, "Reminders on time").
// The site decides what to send and holds the email key; this Worker has only the site's address and the shared secret.
export default {
  async scheduled(event, env) {
    if (!env.CRON_SECRET || !/^https:\/\//.test(env.SITE_URL || '')) throw new Error('Set SITE_URL (starting with https://) and CRON_SECRET on this Worker');
    // redirect: 'manual', so the secret never follows a redirect to another address
    const r = await fetch(new URL('/api/cron/mail', env.SITE_URL), { method: 'POST', redirect: 'manual', headers: { 'x-cron-secret': env.CRON_SECRET } });
    if (!r.ok) throw new Error('The site answered ' + r.status);
    console.log('Reminder run: ' + (await r.text()));
  }
};
