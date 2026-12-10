import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { GUTTER, btnRadius } from '../config.js';
import pcc from '../data/pcc-classes.json';
import { CLASS, CLASSES, classPrice, money } from '../data/shop.js';
import CheckoutPanel from '../components/CheckoutPanel.jsx';
import { paymentsReady } from '../components/StripeCheckout.jsx';

const NICK_EMAIL = 'nickkclark@gmail.com';
const localIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const label = (s) => `${new Date(`${s.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })} · ${s.time}`;

// Register for a farm class outside the PCC program (linked from the Class Calendar page).
// Classes and prices are in shop.js; dates are the class's upcoming sessions on the calendar.
export default function ClassRegister() {
  const today = localIso(new Date());
  const [classId, setClassId] = useState(CLASSES[0].id);
  const chosen = CLASSES.find((c) => c.id === classId);
  const dates = chosen.match ? pcc.sessions.filter((s) => s.date >= today && s.title.includes(chosen.match)) : [];
  const [crn, setCrn] = useState(dates[0]?.crn || '');
  const pickClass = (id) => {
    setClassId(id);
    const c = CLASSES.find((x) => x.id === id);
    setCrn((c.match && pcc.sessions.find((s) => s.date >= today && s.title.includes(c.match))?.crn) || '');
  };
  const [people, setPeople] = useState('1');
  // People already signed up per date. Until it loads (or if it can't), every date shows as open;
  // api/checkout.js checks again before taking payment.
  const [signups, setSignups] = useState(null);
  const spotsLeft = (id) => Math.max(0, CLASS.maxPeople - (signups?.[id] || 0));
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  const handleError = useCallback((msg) => { setError(msg); setOrder(null); }, []);

  const count = parseInt(people, 10) || 0;
  const left = crn ? spotsLeft(crn) : CLASS.maxPeople;
  const full = left === 0;
  const valid = count >= 1 && count <= left;

  useEffect(() => {
    if (order) return; // refreshes when they come back from the payment step
    fetch('/api/class-spots').then((r) => (r.ok ? r.json() : null)).then((d) => d?.signups && setSignups(d.signups)).catch(() => {});
  }, [order]);

  if (order) {
    return <CheckoutPanel order={order} backLabel="Back" onBack={() => setOrder(null)} onError={handleError} />;
  }

  return (
    <section style={{ maxWidth: 1440, margin: '0 auto', padding: `clamp(28px,4vw,56px) ${GUTTER} clamp(56px,8vw,112px)` }}>
      <p className="lede">
        Register for a class at the farm directly, outside the PCC program, for up to {CLASS.maxPeople} people. Prefer to book through PCC? See the <Link to="/calendar">class calendar</Link>.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 560 }}>
        <div className="field">
          <label htmlFor="class-type">Class</label>
          <select id="class-type" className="input" value={classId} onChange={(e) => pickClass(e.target.value)}>
            {CLASSES.map((c) => <option key={c.id} value={c.id}>{c.title} · {money(classPrice(c.id, 1))} per person</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="class-date">Date</label>
          <select id="class-date" className="input" value={crn} onChange={(e) => setCrn(e.target.value)}>
            {dates.map((s) => <option key={s.crn} value={s.crn} disabled={!spotsLeft(s.crn)}>{label(s)}{spotsLeft(s.crn) ? '' : ' · CLASS IS FULL'}</option>)}
            <option value="">{dates.length ? 'Another date: Nick will be in touch' : 'Nick will be in touch to set a date'}</option>
          </select>
          {full && (
            <strong role="status" style={{ fontSize: 20, color: 'var(--color-accent-700)' }}>CLASS IS FULL. Please choose another date.</strong>
          )}
        </div>
        <div className="field">
          <label htmlFor="class-people">Number of people</label>
          <input id="class-people" className="input" type="number" inputMode="numeric" min={1} max={left} disabled={full} value={people} onChange={(e) => setPeople(e.target.value)} />
          {signups && crn && !full && <strong role="status" style={{ fontSize: 16 }}>{left} {left === 1 ? 'spot' : 'spots'} left on this date</strong>}
          {!valid && !full && <span style={{ fontSize: 14, color: 'var(--color-accent-700)' }}>{left === 1 ? 'Only 1 spot is left on this date.' : `Enter 1 to ${left} people.`}</span>}
        </div>

        <div style={{ borderTop: '2px solid var(--color-text)', paddingTop: 16, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 16 }}>
          <span>{chosen.title}: {valid ? `${count} ${count === 1 ? 'person' : 'people'}` : '–'}</span>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: 20 }}><span>Total</span><span>{valid ? money(classPrice(classId, count)) : '–'}</span></div>
          <span style={{ fontSize: 14 }}>Includes card processing. Each class has room for {CLASS.maxPeople}.</span>
        </div>

        <button className="btn btn-primary btn-arrow" disabled={!valid || !paymentsReady} onClick={() => { setError(''); setOrder({ type: 'class', classId, crn, people: count }); }} style={{ borderRadius: btnRadius, minWidth: 220, alignSelf: 'flex-start' }}>
          Continue to payment <span>→</span>
        </button>
        {error && <p role="alert" style={{ margin: 0, fontSize: 14, color: 'var(--color-accent-700)' }}>{error}</p>}
        {!paymentsReady && (
          <p style={{ margin: 0, fontSize: 14 }}>Online registration isn’t available right now. Email <a href={`mailto:${NICK_EMAIL}`}>{NICK_EMAIL}</a> to register.</p>
        )}
      </div>
    </section>
  );
}
