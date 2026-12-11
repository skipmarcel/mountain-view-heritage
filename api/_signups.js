// How many people have paid through the site, as { classes: { pcc_crn: people }, workshop: { 'Day One': people } }.
// Stripe's paid checkouts are the record, so there's no separate list to keep up. Refunds free
// up spots: a full refund frees them all, and a partial one frees its share.
// (The underscore keeps Vercel from making this file its own web address.)
export async function signups(stripe) {
  const counts = { classes: {}, workshop: {} };
  const add = (group, key, n) => { counts[group][key] = (counts[group][key] || 0) + n; };
  const yearAgo = Math.floor(Date.now() / 1000) - 365 * 24 * 60 * 60;
  const sessions = stripe.checkout.sessions.list({ status: 'complete', created: { gte: yearAgo }, limit: 100, expand: ['data.payment_intent.latest_charge'] });
  for await (const s of sessions) {
    const m = s.metadata || {};
    if (s.payment_status !== 'paid' || !['class', 'workshop'].includes(m.order_type)) continue;
    const charge = s.payment_intent?.latest_charge;
    const kept = charge?.amount ? 1 - charge.amount_refunded / charge.amount : 1;
    const people = Math.round(Number(m.people || 1) * kept); // early workshop payments were one person each
    if (m.order_type === 'class' && m.pcc_crn) add('classes', m.pcc_crn, people);
    if (m.order_type === 'workshop') for (const day of (m.days || '').split(', ').filter(Boolean)) add('workshop', day, people);
  }
  return counts;
}
