// The only file that calls Razorpay. Tests pass a fake with the same four calls.
const API = 'https://api.razorpay.com/v1/';

export function razorpayClient(env) {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) return null;
  const authorization = 'Basic ' + btoa(env.RAZORPAY_KEY_ID + ':' + env.RAZORPAY_KEY_SECRET);
  // Throws { status, description }. status 0: no usable answer, so the call may still have worked.
  // The thrown error is always a new one: the original could repeat the request, and with it the key.
  async function call(method, path, body, headers) {
    let r = null, j = null;
    try {
      r = await fetch(API + path, { method, signal: AbortSignal.timeout(8000), headers: { authorization, 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
      j = await r.json();
    } catch (e) { /* reported below */ }
    if (r && r.ok && j) return j;
    const status = r && !r.ok ? r.status : 0;
    throw Object.assign(new Error('Razorpay ' + (status ? 'answered ' + status : 'did not answer')), { status, description: String(j?.error?.description || '').slice(0, 200) });
  }
  const id = encodeURIComponent;
  return {
    order: ({ amount, currency, receipt }) => call('POST', 'orders', { amount, currency, receipt }),
    payment: pid => call('GET', 'payments/' + id(pid)),
    orderPayments: async oid => (await call('GET', 'orders/' + id(oid) + '/payments')).items || [],
    // key: the same key with the same body never pays a refund twice
    refund: (pid, amount, key) => call('POST', 'payments/' + id(pid) + '/refund', { amount, speed: 'normal' }, { 'x-refund-idempotency': key }),
  };
}
