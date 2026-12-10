// Vercel function: tells the class registration page how many people have signed up for each date.
// Only counts are returned, no customer details.

import Stripe from 'stripe';
import { classSignups } from './_class-spots.js';

export default async function handler(req, res) {
  if (!process.env.STRIPE_SECRET_KEY) return res.status(503).json({ error: 'Not set up yet.' });
  try {
    const signups = await classSignups(new Stripe(process.env.STRIPE_SECRET_KEY));
    res.setHeader('Cache-Control', 's-maxage=30');
    res.status(200).json({ signups });
  } catch (err) {
    console.error('Class spots failed:', err.message);
    res.status(502).json({ error: 'Could not load class spots.' });
  }
}
