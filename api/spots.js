// Vercel function: tells the class and workshop registration pages how many people have signed up.
// Only counts are returned, no customer details.

import Stripe from 'stripe';
import { signups } from './_signups.js';

export default async function handler(req, res) {
  if (!process.env.STRIPE_SECRET_KEY) return res.status(503).json({ error: 'Not set up yet.' });
  try {
    const counts = await signups(new Stripe(process.env.STRIPE_SECRET_KEY));
    res.setHeader('Cache-Control', 's-maxage=30');
    res.status(200).json(counts);
  } catch (err) {
    console.error('Spots failed:', err.message);
    res.status(502).json({ error: 'Could not load spots.' });
  }
}
