// Vercel function: Stripe calls this after a payment on the site, and it emails Nick the details
// through Formspree (same form as src/formspree.js). Farm Club renewals are included.
// Needs STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET (from the webhook's page in Stripe).
// Webhook events to select in Stripe: checkout.session.completed,
// checkout.session.async_payment_succeeded, invoice.paid

import Stripe from 'stripe';
import { sendForm } from '../src/formspree.js';
import { money } from '../src/data/shop.js';
import { workshop } from '../src/data/content.js';

// Subjects start with "Payment for ...", which Nick's Gmail filters file into labels. Don't reword
// them without updating his filters.
const SUBJECTS = {
  class: 'Payment for Class',
  event: 'Payment for Event',
  workshop: 'Payment for Workshop',
  membership: 'Payment for Farm Club',
  merch: 'Payment for Shop',
};

const niceDate = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso || '')
  ? new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
  : '');
const paidOn = (seconds) => new Date(seconds * 1000).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', dateStyle: 'full', timeStyle: 'short' });
const address = (a) => [a?.line1, a?.line2, a?.city, [a?.state, a?.postal_code].filter(Boolean).join(' ')].filter(Boolean).join(', ');
const paymentUrl = (pi) => pi && `https://dashboard.stripe.com/payments/${typeof pi === 'string' ? pi : pi.id}`;
const withoutBlanks = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v));

// The details that depend on what was bought. "about" goes at the end of the subject line.
function details(m, session) {
  if (m.order_type === 'class') {
    return { about: m.class, fields: { 'Class': m.class, 'Class date': niceDate(m.date) || 'To be arranged: contact the customer', 'Class time': m.time, 'Number of people': m.people } };
  }
  if (m.order_type === 'event') {
    return { about: `${m.guests} guests`, fields: { 'Event': 'Private event', 'Event date': niceDate(m.event_date) || 'Not given: contact the customer', 'Number of guests': m.guests } };
  }
  if (m.order_type === 'workshop') {
    const labels = (m.days || '').split(', ');
    const days = workshop.days.filter((d) => labels.includes(d.label)).map((d) => `${d.label} (${d.date}): ${d.title}`).join('; ');
    return { about: `${m.people || 1} ${m.people > 1 ? 'people' : 'person'}, ${m.days}`, fields: { 'Workshop': workshop.title, 'Number of people': m.people || '1', 'Days': days, 'Workshop dates': workshop.dates, 'Payment type': m.payment === 'cash deposit' ? 'Non-refundable deposit' : 'Paid in full by card', 'Cash still due': m.cash_due } };
  }
  if (m.order_type === 'membership') {
    return { about: 'new member', fields: { 'Membership': 'New Farm Club member (renews yearly)', 'Membership term': m.term, 'Household members': m.household, 'Address': [m.address, m.city, `${m.state} ${m.zip}`].join(', '), 'Agreement signed by': m.signed_name } };
  }
  const ship = session.collected_information?.shipping_details;
  return {
    about: m.delivery === 'ship' ? 'to ship' : 'farm pickup',
    fields: {
      'Items': (session.line_items?.data || []).map((i) => `${i.quantity} × ${i.description}`).join('; '),
      'Delivery': m.delivery === 'ship' ? 'Ship to customer' : 'Farm pickup',
      'Ship to': ship && `${ship.name}, ${address(ship.address)}`,
    },
  };
}

function checkoutEmail(session) {
  const m = session.metadata;
  const customer = session.customer_details || {};
  const name = m.name || customer.name || customer.email;
  const { about, fields } = details(m, session);
  return withoutBlanks({
    _subject: `${SUBJECTS[m.order_type]}: ${name}, ${about}`,
    'Customer': name,
    email: customer.email || m.email, // Formspree makes this the reply-to address
    'Phone': customer.phone || m.phone,
    ...fields,
    'Amount paid': money(session.amount_total),
    'Ordered on': paidOn(session.created),
    'View in Stripe': paymentUrl(session.payment_intent) || 'https://dashboard.stripe.com/subscriptions',
  });
}

function renewalEmail(invoice) {
  const m = invoice.parent?.subscription_details?.metadata || {};
  if (m.order_type !== 'membership') return null;
  return withoutBlanks({
    _subject: `${SUBJECTS.membership}: ${m.name}, yearly renewal`,
    'Customer': m.name,
    email: invoice.customer_email || m.email,
    'Phone': m.phone,
    'Membership': 'Farm Club yearly renewal',
    'Address': [m.address, m.city, `${m.state} ${m.zip}`].join(', '),
    'Amount paid': money(invoice.amount_paid),
    'Paid on': paidOn(invoice.status_transitions?.paid_at || invoice.created),
    'View in Stripe': `https://dashboard.stripe.com/invoices/${invoice.id}`,
  });
}

async function emailFor(event, stripe) {
  if (event.type === 'invoice.paid') {
    // The first year's payment is covered by its checkout session.
    if (event.data.object.billing_reason !== 'subscription_cycle') return null;
    return renewalEmail(await stripe.invoices.retrieve(event.data.object.id));
  }
  if (!['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) return null;
  const session = await stripe.checkout.sessions.retrieve(event.data.object.id, { expand: ['line_items'] });
  // Slow payment methods complete checkout before the money arrives; they send the second event later.
  if (session.payment_status !== 'paid') return null;
  return SUBJECTS[session.metadata?.order_type] ? checkoutEmail(session) : null;
}

export async function POST(request) {
  const { STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET } = process.env;
  if (!STRIPE_SECRET_KEY || !STRIPE_WEBHOOK_SECRET) return new Response('Webhook is not set up yet.', { status: 503 });

  const stripe = new Stripe(STRIPE_SECRET_KEY);
  let event;
  try {
    event = await stripe.webhooks.constructEventAsync(await request.text(), request.headers.get('stripe-signature') || '', STRIPE_WEBHOOK_SECRET);
  } catch {
    return new Response('Invalid signature.', { status: 400 });
  }

  try {
    const email = await emailFor(event, stripe);
    if (email) await sendForm(email);
    return new Response('OK');
  } catch (err) {
    // An error response makes Stripe try again later.
    console.error('Payment email failed:', event.id, err.message);
    return new Response('Email failed.', { status: 500 });
  }
}
