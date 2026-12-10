// How many people have paid through the site for each class date, as { pcc_crn: people }.
// Stripe's paid checkouts are the record, so there's no separate list to keep up. Refunds free
// up spots: a full refund frees them all, and a partial one frees its share.
// (The underscore keeps Vercel from making this file its own web address.)
export async function classSignups(stripe) {
  const signups = {};
  const yearAgo = Math.floor(Date.now() / 1000) - 365 * 24 * 60 * 60;
  const sessions = stripe.checkout.sessions.list({ status: 'complete', created: { gte: yearAgo }, limit: 100, expand: ['data.payment_intent.latest_charge'] });
  for await (const s of sessions) {
    const { order_type, pcc_crn, people } = s.metadata || {};
    if (order_type !== 'class' || !pcc_crn || s.payment_status !== 'paid') continue;
    const charge = s.payment_intent?.latest_charge;
    const kept = charge?.amount ? 1 - charge.amount_refunded / charge.amount : 1;
    signups[pcc_crn] = (signups[pcc_crn] || 0) + Math.round(Number(people) * kept);
  }
  return signups;
}
