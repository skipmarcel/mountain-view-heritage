// Vercel function: creates a Stripe Checkout Session for the embedded checkout on
// /shop and /events/pay, and returns its client secret.
// Needs the STRIPE_SECRET_KEY environment variable (Vercel → Settings → Environment Variables).
// Prices always come from src/data/shop.js, never from the browser.

import Stripe from 'stripe';
import { MERCH, MAX_PER_ITEM, SHIPPING, PICKUP_ADDRESS, EVENT, WORKSHOP, MEMBERSHIP, CLASS, CLASSES, classPrice, money, workshopPrice, workshopCashDue } from '../src/data/shop.js';
import { VERSION, FIELDS, membershipTerm, signatureMatches } from '../src/data/membership.js';
import { workshop } from '../src/data/content.js';
import { signups } from './_signups.js';
import pcc from '../src/data/pcc-classes.json' with { type: 'json' };

function merchSession({ items = {}, delivery }, origin) {
  const line_items = MERCH.map((p) => ({ p, qty: Math.min(MAX_PER_ITEM, Math.max(0, parseInt(items[p.id], 10) || 0)) }))
    .filter(({ qty }) => qty > 0)
    .map(({ p, qty }) => ({
      quantity: qty,
      price_data: { currency: 'usd', unit_amount: p.price, product_data: { name: p.name, images: [origin + p.img] } },
    }));
  if (!line_items.length) throw new Error('Your order is empty.');

  const shipping = delivery === 'ship'
    ? {
        shipping_address_collection: { allowed_countries: ['US'] },
        shipping_options: [{ shipping_rate_data: { type: 'fixed_amount', display_name: SHIPPING.label, fixed_amount: { amount: SHIPPING.price, currency: 'usd' } } }],
      }
    : { custom_text: { submit: { message: `Pick up at the farm: ${PICKUP_ADDRESS}` } } };

  const summary = `Shop order (${delivery === 'ship' ? 'ship' : 'farm pickup'}): ${line_items.map((i) => `${i.quantity} × ${i.price_data.product_data.name}`).join(', ')}`;
  return { summary, line_items, ...shipping, metadata: { order_type: 'merch', delivery: delivery === 'ship' ? 'ship' : 'pickup' } };
}

function eventSession({ guests, eventDate }) {
  const count = parseInt(guests, 10);
  if (!(count >= EVENT.minGuests && count <= EVENT.maxGuests)) throw new Error(`Events are for ${EVENT.minGuests}–${EVENT.maxGuests} guests.`);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(eventDate || '') ? eventDate : '';

  return {
    summary: `Private event: ${count} guests${date ? `, ${date}` : ''}`,
    line_items: [{
      quantity: count,
      price_data: { currency: 'usd', unit_amount: EVENT.pricePerPerson, product_data: { name: 'Private event (per person)', ...(date && { description: `Event date: ${date}` }) } },
    }],
    phone_number_collection: { enabled: true },
    metadata: { order_type: 'event', guests: String(count), event_date: date },
  };
}

// payment: 'card' pays in full now; 'cash' pays a non-refundable deposit now and the rest in cash on the day.
function workshopSession({ days, payment, people }) {
  const chosen = Array.isArray(days) ? days : [];
  const picked = workshop.days.filter((d) => chosen.includes(d.label));
  if (!picked.length) throw new Error('Please choose at least one day.');
  const guests = parseInt(people, 10);
  if (!(guests >= 1 && guests <= WORKSHOP.maxGuests)) throw new Error(`You can register 1 to ${WORKSHOP.maxGuests} people.`);
  const who = `${guests} ${guests === 1 ? 'person' : 'people'}`;
  const total = workshop.days.length;
  const cash = payment === 'cash';
  const howMany = picked.length === total ? 'all three days' : picked.length === 1 ? '1 day' : `${picked.length} days`;
  const dayList = `${workshop.dates}. ${picked.map((d) => `${d.label}: ${d.title}`).join(', ')}`;
  const due = workshopCashDue(picked.length, total) * guests;

  return {
    summary: `${workshop.title}: ${who}, ${howMany} (${picked.map((d) => d.label).join(', ')}), ${cash ? `non-refundable deposit, ${money(due)} cash due` : 'paid in full'}`,
    line_items: [{
      quantity: guests,
      price_data: {
        currency: 'usd',
        unit_amount: cash ? WORKSHOP.deposit : workshopPrice(picked.length, total),
        product_data: cash
          ? { name: `${workshop.title}: non-refundable deposit per person (${howMany})`, description: `${dayList}. Balance of ${money(due)} due in cash on your first day.` }
          : { name: `${workshop.title}: ${howMany} (per person)`, description: dayList },
      },
    }],
    phone_number_collection: { enabled: true },
    ...(cash && { custom_text: { submit: { message: `This deposit is non-refundable. Bring the balance of ${money(due)} in cash on your first day.` } } }),
    metadata: { order_type: 'workshop', people: String(guests), payment: cash ? 'cash deposit' : 'card', days: picked.map((d) => d.label).join(', '), ...(cash && { cash_due: money(due) }) },
  };
}

const todayPacific = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });

// Private class registration outside PCC. The visitor picks a class, and a date from its upcoming
// sessions on the Class Calendar when there are any (otherwise Nick arranges the date with them).
function classSession({ classId, crn, people }) {
  const c = CLASSES.find((x) => x.id === classId);
  if (!c) throw new Error('Please choose a class.');
  const count = parseInt(people, 10);
  if (!(count >= 1 && count <= CLASS.maxPeople)) throw new Error(`You can register 1 to ${CLASS.maxPeople} people.`);
  let session = null;
  if (crn) {
    session = pcc.sessions.find((s) => s.crn === String(crn) && s.date >= todayPacific() && c.match && s.title.includes(c.match));
    if (!session) throw new Error('That date is no longer available. Please choose another.');
  }
  const when = session
    ? `${new Date(`${session.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}, ${session.time}`
    : 'Date to be arranged with Nick';

  return {
    summary: `Class: ${c.title}, ${count} ${count === 1 ? 'person' : 'people'}. ${when}`,
    line_items: [{
      quantity: 1,
      price_data: {
        currency: 'usd',
        unit_amount: classPrice(c.id, count),
        product_data: { name: `${c.title}: ${count} ${count === 1 ? 'person' : 'people'}`, description: `${when}. At the farm in Oregon City.` },
      },
    }],
    phone_number_collection: { enabled: true },
    metadata: {
      order_type: 'class', class: c.title, people: String(count),
      date: session ? session.date : 'to be arranged', time: session ? session.time : '', pcc_crn: session ? session.crn : '',
    },
  };
}

// Farm Club membership: a yearly subscription. The signed agreement details go into Stripe's
// metadata, so each member's payment record also shows what they signed and when.
function membershipSession({ member = {}, signature, agreed }) {
  const m = {};
  for (const f of FIELDS) {
    m[f.key] = String(member[f.key] ?? '').trim().replace(/\s+/g, ' ').slice(0, f.max);
    if (f.required && !m[f.key]) throw new Error(`Please fill in ${f.label.toLowerCase()}.`);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m.email)) throw new Error('Please enter a valid email address.');
  if (agreed !== true) throw new Error('Please confirm that you agree to the Membership Agreement.');
  if (!signatureMatches(signature, m.name)) throw new Error('Please type your full name exactly as entered above to sign.');

  const term = membershipTerm();
  const record = {
    order_type: 'membership',
    agreement_version: VERSION,
    signed_name: String(signature).trim().replace(/\s+/g, ' ').slice(0, 100),
    signed_at: new Date().toISOString(),
    term: `${term.from} to ${term.to}`,
    ...m,
  };
  return {
    mode: 'subscription',
    customer_email: m.email,
    line_items: [{
      quantity: 1,
      price_data: {
        currency: 'usd',
        unit_amount: MEMBERSHIP.annualFee,
        recurring: { interval: 'year' },
        product_data: { name: 'Mountain View Heritage Farm Club membership (yearly)' },
      },
    }],
    custom_text: { submit: { message: `Your membership renews every year at ${money(MEMBERSHIP.annualFee)} until you cancel. To cancel, email Nick before your renewal date.` } },
    metadata: record,
    subscription_data: { description: `Farm Club membership: ${m.name}`, metadata: record },
  };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
  if (!process.env.STRIPE_SECRET_KEY) return res.status(503).json({ error: 'Online payments are not set up yet.' });

  const origin = `${req.headers['x-forwarded-proto'] || 'https'}://${req.headers.host}`;
  const body = req.body || {};
  let params;
  try {
    params = body.type === 'event' ? eventSession(body)
      : body.type === 'workshop' ? workshopSession(body)
      : body.type === 'membership' ? membershipSession(body)
      : body.type === 'class' ? classSession(body)
      : merchSession(body, origin);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  try {
    // summary is the payment's description in Stripe (Transactions list and receipts). The
    // metadata is copied onto the payment too, so its page in the dashboard shows the details.
    const { summary, ...sessionParams } = params;
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    if (body.type === 'class' && params.metadata.pcc_crn) {
      const left = CLASS.maxPeople - ((await signups(stripe)).classes[params.metadata.pcc_crn] || 0);
      if (left <= 0) return res.status(409).json({ error: 'CLASS IS FULL. Please choose another date.' });
      if (Number(params.metadata.people) > left) return res.status(409).json({ error: `Only ${left} ${left === 1 ? 'spot is' : 'spots are'} left on that date.` });
    }
    if (body.type === 'workshop') {
      const taken = (await signups(stripe)).workshop;
      for (const day of params.metadata.days.split(', ')) {
        const left = WORKSHOP.maxGuests - (taken[day] || 0);
        if (left <= 0) return res.status(409).json({ error: `${day} is full. Please choose other days.` });
        if (Number(params.metadata.people) > left) return res.status(409).json({ error: `Only ${left} ${left === 1 ? 'spot is' : 'spots are'} left on ${day}.` });
      }
    }
    const session = await stripe.checkout.sessions.create({
      ui_mode: 'embedded_page',
      mode: 'payment', // membershipSession overrides this with 'subscription'
      return_url: `${origin}/thanks?type=${['event', 'workshop', 'membership', 'class'].includes(body.type) ? body.type : 'merch'}${params.metadata.cash_due ? `&due=${encodeURIComponent(params.metadata.cash_due)}` : ''}`,
      ...sessionParams,
      ...(summary && { payment_intent_data: { description: summary.slice(0, 1000), metadata: params.metadata } }),
    });
    res.status(200).json({ clientSecret: session.client_secret });
  } catch (err) {
    console.error('Stripe checkout failed:', err.message);
    res.status(500).json({ error: 'Could not start checkout. Please try again.' });
  }
}
