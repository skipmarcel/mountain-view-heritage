import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { GUTTER, btnRadius } from '../config.js';
import { workshop } from '../data/content.js';
import { WORKSHOP, money, workshopPrice, workshopCashDue } from '../data/shop.js';
import CheckoutPanel from '../components/CheckoutPanel.jsx';
import { paymentsReady } from '../components/StripeCheckout.jsx';

const NICK_EMAIL = 'nickkclark@gmail.com';
const TOTAL_DAYS = workshop.days.length;
const row = { display: 'flex', justifyContent: 'space-between', gap: 16 };
const option = { display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer' };

// Registration and payment for the workshop; the "Register now" button on the Events page links here.
// Each day has room for WORKSHOP.maxGuests (shop.js); api/spots.js counts who has paid.
export default function WorkshopPay() {
  const [days, setDays] = useState(workshop.days.map((d) => d.label));
  const [people, setPeople] = useState('1');
  // People already signed up per day. Until it loads (or if it can't), every day shows as open;
  // api/checkout.js checks again before taking payment.
  const [signups, setSignups] = useState(null);
  const spotsLeft = (label) => Math.max(0, WORKSHOP.maxGuests - (signups?.[label] || 0));
  const [payment, setPayment] = useState('card'); // card | cash
  const [agreed, setAgreed] = useState(false);
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  const handleError = useCallback((msg) => { setError(msg); setOrder(null); }, []);

  useEffect(() => {
    if (order) return; // refreshes when they come back from the payment step
    fetch('/api/spots').then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!d?.workshop) return;
      setSignups(d.workshop);
      setDays((ds) => ds.filter((label) => WORKSHOP.maxGuests - (d.workshop[label] || 0) > 0));
    }).catch(() => {});
  }, [order]);

  const toggle = (label) => setDays((d) => (d.includes(label) ? d.filter((x) => x !== label) : [...d, label]));
  const count = days.length;
  const guests = parseInt(people, 10) || 0;
  const left = Math.min(WORKSHOP.maxGuests, ...days.map(spotsLeft));
  const allFull = signups && workshop.days.every((d) => !spotsLeft(d.label));
  const validGuests = guests >= 1 && guests <= left;
  const cash = payment === 'cash';
  const n = validGuests ? guests : 1;
  const cardTotal = workshopPrice(count, TOTAL_DAYS) * n;
  const cashTotal = workshopPrice(count, TOTAL_DAYS, true) * n;
  const cashDue = workshopCashDue(count, TOTAL_DAYS) * n;
  const deposit = WORKSHOP.deposit * n;
  const ready = count > 0 && validGuests && (!cash || agreed) && paymentsReady;
  const who = `${n} ${n === 1 ? 'person' : 'people'}`;

  if (order) {
    return <CheckoutPanel order={order} backLabel="Back" onBack={() => setOrder(null)} onError={handleError} />;
  }

  return (
    <section style={{ maxWidth: 1440, margin: '0 auto', padding: `clamp(28px,4vw,56px) ${GUTTER} clamp(56px,8vw,112px)` }}>
      <p className="lede">
        Register for the {workshop.title}, {workshop.dates}. Choose your days, how many people, and how you’d like to pay. Each day has room for {WORKSHOP.maxGuests}. Questions? <Link to="/contact">Get in touch</Link>.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 28, maxWidth: 560 }}>
        <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <legend className="kicker accent" style={{ marginBottom: 12 }}>Which days?</legend>
          {workshop.days.map((d) => {
            const dayLeft = spotsLeft(d.label);
            return (
              <label key={d.label} style={{ ...option, ...(signups && !dayLeft && { cursor: 'default', opacity: 0.6 }) }}>
                <input type="checkbox" checked={days.includes(d.label)} disabled={Boolean(signups) && !dayLeft} onChange={() => toggle(d.label)} style={{ marginTop: 4 }} />
                <span>
                  {d.label} ({d.date}): {d.title}
                  {signups && <><br /><strong style={{ fontSize: 14, color: dayLeft ? 'inherit' : 'var(--color-accent-700)' }}>{dayLeft ? `${dayLeft} ${dayLeft === 1 ? 'spot' : 'spots'} left` : 'FULL'}</strong></>}
                </span>
              </label>
            );
          })}
          {allFull && <strong role="status" style={{ fontSize: 20, color: 'var(--color-accent-700)' }}>The workshop is full.</strong>}
        </fieldset>

        <div className="field">
          <label htmlFor="workshop-people">Number of people</label>
          <input id="workshop-people" className="input" type="number" inputMode="numeric" min={1} max={left} disabled={allFull} value={people} onChange={(e) => setPeople(e.target.value)} />
          {signups && count > 0 && !allFull && <strong role="status" style={{ fontSize: 16 }}>{left} {left === 1 ? 'spot' : 'spots'} left{count > 1 ? ' on every day you chose' : ''}</strong>}
          {!validGuests && !allFull && count > 0 && <span style={{ fontSize: 14, color: 'var(--color-accent-700)' }}>{left === 1 ? 'Only 1 spot is left.' : `Enter 1 to ${left} people.`}</span>}
        </div>

        <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <legend className="kicker accent" style={{ marginBottom: 12 }}>How would you like to pay?</legend>
          <label style={option}>
            <input type="radio" name="payment" checked={!cash} onChange={() => setPayment('card')} style={{ marginTop: 4 }} />
            <span><strong>Card, in full now{count ? `: ${money(cardTotal)}` : ''}</strong><br /><span style={{ fontSize: 14 }}>Per person: {money(WORKSHOP.perDay)} per day · {money(WORKSHOP.allDays)} for all three days</span></span>
          </label>
          <label style={option}>
            <input type="radio" name="payment" checked={cash} onChange={() => setPayment('cash')} style={{ marginTop: 4 }} />
            <span><strong>Cash on the day{count ? `: ${money(cashTotal)}` : ''}</strong><br /><span style={{ fontSize: 14 }}>Per person: {money(WORKSHOP.cashPerDay)} per day · {money(WORKSHOP.cashAllDays)} for all three days. Hold each spot with a {money(WORKSHOP.deposit)} non-refundable card deposit now; {money(WORKSHOP.depositCredit)} of it comes off your cash balance.</span></span>
          </label>
        </fieldset>

        <div style={{ borderTop: '2px solid var(--color-text)', paddingTop: 16, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 16 }}>
          {count > 0 && <span>{who} · {count === TOTAL_DAYS ? 'all three days' : `${count} ${count === 1 ? 'day' : 'days'}`}</span>}
          {!count ? <span>No days chosen</span> : cash ? (
            <>
              <div style={{ ...row, fontWeight: 800, fontSize: 20 }}><span>Deposit due now</span><span>{money(deposit)}</span></div>
              <div style={row}><span>Cash due on your first day</span><span>{money(cashDue)}</span></div>
            </>
          ) : (
            <div style={{ ...row, fontWeight: 800, fontSize: 20 }}><span>Total due now</span><span>{money(cardTotal)}</span></div>
          )}
          <span style={{ fontSize: 14 }}>{workshop.priceNote}</span>
        </div>

        {cash && count > 0 && (
          <label style={option}>
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} style={{ marginTop: 4 }} />
            <span>I understand the {money(deposit)} deposit is non-refundable, and I’ll bring {money(cashDue)} in cash on my first day.</span>
          </label>
        )}

        <button className="btn btn-primary btn-arrow" disabled={!ready} onClick={() => { setError(''); setOrder({ type: 'workshop', days, payment, people: guests }); }} style={{ borderRadius: btnRadius, minWidth: 220, alignSelf: 'flex-start' }}>
          {cash ? 'Pay deposit' : 'Continue to payment'} <span>→</span>
        </button>
        {error && <p role="alert" style={{ margin: 0, fontSize: 14, color: 'var(--color-accent-700)' }}>{error}</p>}
        {!paymentsReady && (
          <p style={{ margin: 0, fontSize: 14 }}>Online payment isn’t available right now. Email <a href={`mailto:${NICK_EMAIL}`}>{NICK_EMAIL}</a> to arrange payment.</p>
        )}
      </div>
    </section>
  );
}
