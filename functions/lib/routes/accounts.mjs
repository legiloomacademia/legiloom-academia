// Account routes: the signed-in student's own records.
export async function handle(ctx, req) {
  const { store, ok, err, studentOf, studentView, researchStudentView } = ctx;
  const { method, seg } = req;
  const p0 = seg[0], p1 = seg[1];
  if (p0 === 'me' && !p1 && method === 'GET') {
    const s = await studentOf(req); if (!s.account) return err(s.status, s.error);
    const a = s.account, mine = d => d.account === a.id && !d.reserved, newest = (x, y) => y.createdAt - x.createdAt;
    const bookings = []; for (const b of (await store.all('booking')).filter(mine).sort(newest)) bookings.push(await studentView(b));
    // shortcut: reads every booking and paper, like every list here; add an index row per account if records reach the thousands.
    return ok({ account: { name: a.name, email: a.email, phone: a.phone || '', blocked: !!a.blocked }, bookings, papers: (await store.all('research')).filter(mine).sort(newest).map(researchStudentView) });
  }
  return null;
}
