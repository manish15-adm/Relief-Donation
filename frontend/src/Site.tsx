// The public pages: what anyone can read before signing in. No camp or donor data is shown here.
import { useEffect, useRef, useState } from 'react';
import { PREVIEW, type DemoInfo } from './api';
import { LANGUAGES, t } from './i18n';
import { IconAlert, IconArrow, IconBook, IconBox, IconCheck, IconClock, IconCog, IconEye, IconGift, IconHeart, IconInfo, IconMail, IconMenu, IconPlus, IconPhone, IconPin, IconShield, IconTruck, IconUsers, IconX, Logo } from './Icons';
// Results of the standard simulation run (ai-service/app/simulation.py, 400 donors, seed 61), saved with each release.
import sim from './data/simulation.json';
import { getPrefs, setPrefs, SIZES, type Lang } from './prefs';
import { Link } from './router';
import { ModuleVisual } from './ModuleVisual';
import { ReliefSlides } from './Scenes';
import heroImage from './relief-images/reference-illustration.webp';
import handoverImage from './relief-images/hero.webp';
import { DonorSignIn, StaffAccessLinks, type SignedIn } from './SignIn';

const tr = (en:string, hi:string, gu:string) => ({en,hi,gu})[getPrefs().lang];

/** Language, text size and high-contrast controls. They sit at the very top of every public page. */
export function DisplayControls({ onLight = false, only = 'all' }: { onLight?: boolean; only?: 'all' | 'language' | 'display' }) {
  const p = getPrefs();
  const cls = onLight ? 'chips onlight' : 'chips';
  return (
    <>
      {only !== 'display' && <span className={cls} role="group" aria-label={t('c.language')}>
        {LANGUAGES.map((l) => (
          <button key={l.id} className="sys" lang={l.id} aria-pressed={p.lang === l.id} onClick={() => setPrefs({ lang: l.id as Lang })}>{l.label}</button>
        ))}
      </span>}
      {only !== 'language' && <><span className={cls} role="group" aria-label={t('c.textSize')}>
        {SIZES.map((s) => <button key={s.id} aria-pressed={p.size === s.id} aria-label={`${t('c.textSize')} ${s.label}`} onClick={() => setPrefs({ size: s.id })}>{s.label}</button>)}
      </span>
      <span className={cls}>
        <button aria-pressed={p.theme === 'contrast'} onClick={() => setPrefs({ theme: p.theme === 'contrast' ? 'tarp' : 'contrast' })}>High contrast</button>
      </span></>}
    </>
  );
}

export function SiteFrame({ route, children }: { route: string; children: React.ReactNode }) {
  const [menu, setMenu] = useState(false);
  const links: [string, string][] = [['home', t('n.home')], ['how-it-works', t('n.how')], ['results', t('n.impact')], ['help', t('n.help')]];
  return (
    <>
      <a className="skip" href="#content" onClick={(e) => { e.preventDefault(); document.getElementById('content')?.focus(); }}>{t('c.skip')}</a>
      {PREVIEW && <div className="preview-banner">Preview: simulated backend, data resets when the page reloads</div>}
      <header className="site-nav civic-header">
        <div className="wrap">
          <Link to="home" className="brand"><Logo size={39} /><strong>Relief<span>Match</span></strong></Link>
          <nav className={menu ? 'site-links open' : 'site-links'} aria-label="Main">
            {links.map(([to, label]) => <Link key={to} to={to} current={route === to} onClick={() => setMenu(false)}>{label}</Link>)}
          </nav>
          <div className="header-languages"><DisplayControls onLight only="language" /></div>
          <Link to="sign-in" className="civic-sign" onClick={() => setMenu(false)}>{t('c.signIn')} <IconArrow size={16}/></Link>
          <button className="menu-btn" aria-expanded={menu} aria-label="Menu" onClick={() => setMenu((m) => !m)}><IconMenu /></button>
        </div>
      </header>
      <main id="content" tabIndex={-1}>{children}</main>
      <footer className="site-foot">
        <div className="wrap">
          <span>ReliefMatch v0.8.6, part of SurakshaSetu 360 · <Link to="privacy">Test data</Link></span>
          <span className="footer-controls"><DisplayControls onLight only="display" /></span><span className="row gap"><Link to="accessibility">{t('n.access')}</Link><Link to="privacy">{t('n.privacy')}</Link><Link to="help">{t('n.help')}</Link></span>
        </div>
      </footer>
    </>
  );
}

const pct = (n: number) => `${Math.round(n)}%`;

/** Dots under a row that is swiped on a phone: they show which card is in view. Hidden on wide screens. */
function SwipeDots({ row, count }: { row: React.RefObject<HTMLElement | null>; count: number }) {
  const [at, setAt] = useState(0);
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const onScroll = () => setAt(Math.round((el.scrollLeft / Math.max(1, el.scrollWidth - el.clientWidth)) * (count - 1)));
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [row, count]);
  return <div className="swipe-hint" aria-hidden="true">{Array.from({ length: count }, (_, i) => <i key={i} className={i === at ? 'on' : ''} />)}</div>;
}

export function Home({ demo, onDone }: { demo: DemoInfo | null; onDone: (r: SignedIn) => void }) {
  const r = sim.repeat;
  const journey = useRef<HTMLOListElement>(null);
  const proofs = useRef<HTMLDivElement>(null);
  return (
    <>
      <div className="wrap civic-home">
        <section className="civic-intro">
          <div className="pitch">
            <p className="eyebrow"><i/>{tr('Relief coordination','राहत समन्वय','રાહત સંકલન')}</p>
            <h1>{tr('Give where it’s','मदद वहीं करें,','મદદ ત્યાં કરો,')} <em>{tr('needed most.','जहाँ ज़रूरत है।','જ્યાં જરૂર છે.')}</em></h1>
            <p className="intro-lead">{tr('Find a nearby relief camp that needs what you can give. Check the quantity, get a delivery time and follow your donation to the camp.','पास के राहत शिविर की ज़रूरत से अपने सामान का मिलान करें। मात्रा, समय और डिलीवरी की स्थिति देखें।','નજીકના રાહત કેમ્પની જરૂરિયાત સાથે તમારા સામાનનો મેળ કરો. જથ્થો, સમય અને ડિલિવરીની સ્થિતિ જુઓ.')}</p>
            <div className="pitch-actions">
              <button className="primary" onClick={() => document.getElementById('quick-signin')?.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})}>{tr('Offer supplies','सामान दें','સામાન આપો')} <IconArrow size={18}/></button>
              <Link className="outline-action" to="explore-needs"><IconPin size={18}/>{tr('Explore needs','ज़रूरतें देखें','જરૂરિયાત જુઓ')}</Link>
            </div>
            <small className="trust-line"><IconShield size={16}/>{tr('Verified requests only. Goods only. No payments.','केवल सत्यापित माँगें और सामान। पैसे नहीं।','ફક્ત ચકાસેલી જરૂરિયાતો અને વસ્તુઓ. પૈસા નહીં.')}</small>
          </div>
          <figure className="civic-hero-art"><img src={heroImage} alt="" fetchPriority="high"/><figcaption>{tr('AI-generated illustration','AI से निर्मित चित्र','AI દ્વારા બનાવેલું ચિત્ર')}</figcaption></figure>
        </section>
        <section className="rolePaths" aria-labelledby="role-h">
          <div className="path-title"><h2 id="role-h">{tr('How will you help?','आप कैसे मदद करेंगे?','તમે કેવી રીતે મદદ કરશો?')}</h2><Link to="how-it-works">{t('n.how')} <IconArrow size={16}/></Link></div>
          <div className="civic-roles">
            <Link to="sign-in" className="role-path"><i><IconBox size={23}/></i><span><b>{tr('Donate goods','सामान दें','સામાન આપો')}</b><small>{t('h.giveText')}</small></span><IconArrow size={18}/></Link>
            <Link to="volunteer-login" className="role-path"><i><IconPin size={23}/></i><span><b>{tr('Post a need','ज़रूरत दर्ज करें','જરૂરિયાત નોંધો')}</b><small>{t('h.campText')}</small></span><IconArrow size={18}/></Link>
            <Link to="coordinator-login" className="role-path"><i><IconShield size={23}/></i><span><b>{tr('Coordinate relief','राहत का समन्वय करें','રાહતનું સંકલન કરો')}</b><small>{t('h.coordText')}</small></span><IconArrow size={18}/></Link>
          </div>
        </section>
        <section className="quick-deck section">
          <div className="quick-story"><figure><img src={handoverImage} alt="" loading="lazy"/><figcaption>{tr('AI-generated relief scene','AI से निर्मित राहत दृश्य','AI દ્વારા બનાવેલું રાહત દૃશ્ય')}</figcaption></figure>
            <h2>{t('h.title')}</h2><p className="muted">{t('h.lead')}</p>
            <ul className="hero-points">
              {(['h.promise1', 'h.promise2', 'h.promise3'] as const).map((k) => <li key={k}><IconCheck size={20} /><span>{t(k)}</span></li>)}
            </ul>
          </div>
          <div className="card" id="quick-signin">
            <h2>{t('s.donor')}</h2><p className="muted">{t('s.donorText')}</p>
            <DonorSignIn demo={demo} onDone={onDone} />
            <StaffAccessLinks/>
          </div>
        </section>
        <section className="gallery-deck" aria-labelledby="gallery-title"><div className="gallery-heading"><h2 id="gallery-title">{tr('Relief in action','राहत कार्य','રાહત કાર્ય')}</h2><small>{tr('AI-generated scenes','AI से निर्मित दृश्य','AI દ્વારા બનાવેલ દૃશ્યો')}</small></div><ReliefSlides /></section>
        <section className="section" aria-labelledby="journey-h">
          <h2 id="journey-h">{t('h.journey')}</h2>
          <ol className="journey" ref={journey}>
            <li><b>{t('h.s1')}</b><span>{t('h.s1t')}</span></li>
            <li><b>{t('h.s2')}</b><span>{t('h.s2t')}</span></li>
            <li><b>{t('h.s3')}</b><span>{t('h.s3t')}</span></li>
            <li><b>{t('h.s4')}</b><span>{t('h.s4t')}</span></li>
          </ol>
          <SwipeDots row={journey} count={4} />
        </section>
        <section className="section" aria-labelledby="proof-h">
          <h2 id="proof-h">{t('h.proof')}</h2>
          <div className="proofs swipe-row" ref={proofs}>
            <div className="proof-fig bad"><i className="chip"><IconX size={20} /></i><b>{pct(r.unusableShareToday)}</b><span>{t('h.proofA')}</span></div>
            <div className="proof-fig good"><i className="chip"><IconCheck size={20} /></i><b>{pct(r.unusableShareMatched)}</b><span>{t('h.proofB')}</span></div>
            <div className="proof-fig blue"><i className="chip"><IconPlus size={20} /></i><b>{pct(r.highPriorityCoverageMatched)}</b><span>{t('h.proofC')} {pct(r.highPriorityCoverageToday)}</span></div>
          </div>
          <SwipeDots row={proofs} count={3} />
          <p className="muted small" style={{ marginTop: '0.8rem' }}><Link to="results">{t('h.proofNote', { n: sim.donors })}</Link></p>
          <ul className="promises">
            <li><IconCheck size={20} /><span>{t('h.promise4')}</span></li>
          </ul>
        </section>
      </div>
    </>
  );
}

function TextPage({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="wrap section"><div className="prose"><h1>{title}</h1><ModuleVisual variant="public" />{children}</div></div>;
}

export function HowItWorks() {
  return (
    <TextPage title={t('n.how')}>
      <ol className="journey" style={{ maxWidth: 'none', marginBottom: '2rem' }}>
        <li><b>{t('h.s1')}</b><span>{t('h.s1t')}</span></li>
        <li><b>{t('h.s2')}</b><span>{t('h.s2t')}</span></li>
        <li><b>{t('h.s3')}</b><span>{t('h.s3t')}</span></li>
        <li><b>{t('h.s4')}</b><span>{t('h.s4t')}</span></li>
      </ol>
      <h2><i className="eico"><IconGift size={18} /></i>If you want to give</h2>
      <ol>
        <li>Create a donor account using your mobile number and a password. Return with those same credentials.</li>
        <li>Say what you have: type it, speak it, or send a photo. English, Hindi and Gujarati all work.</li>
        <li>You see the camp that needs it most and is nearest to you, with a one-hour time to bring it. If you cannot travel, ask for a pickup and a transport partner collects it.</li>
        <li>If camps cannot use an item, you are told so straight away, and shown what is needed instead.</li>
        <li>If your item is close to what a camp asked for, such as warm clothes for a camp that asked for sweaters, a coordinator decides whether it can be used and you are told the answer.</li>
        <li>When the camp receives your items, you get a thank-you with how much of that need is now covered.</li>
      </ol>
      <h2><i className="eico"><IconPin size={18} /></i>If you work in a relief camp</h2>
      <ol>
        <li>Register as an NGO volunteer. An administrator approves each registration.</li>
        <li>Post what the camp needs: item, quantity, how urgent, and a photo as proof.</li>
        <li>A coordinator checks the request with the camp. You see whether it was published or sent back, and why.</li>
        <li>When donors arrive, mark each delivery as received.</li>
      </ol>
      <h2><i className="eico"><IconShield size={18} /></i>If you coordinate relief</h2>
      <ol>
        <li>Urgent requests open at the side of your screen so they are not missed.</li>
        <li>Each request comes with automatic checks: a new location, a possible duplicate, a quantity that is far above what the camp's headcount suggests, stock already on hand, a re-used proof photo.</li>
        <li>You record how you verified it, correct the quantity if needed, and publish it or send it back with a reason.</li>
        <li>You approve or decline near matches, assign transport partners, and watch the live board.</li>
      </ol>
      <h2><i className="eico"><IconTruck size={18} /></i>If you move goods</h2>
      <p>Transport and courier partners have their own sign-in. They accept or decline pickup requests, see the pickup address and the camp, and mark the items as picked up.</p>
      <h2><i className="eico"><IconX size={18} /></i>What ReliefMatch does not do</h2>
      <ul>
        <li>It does not take money. It matches goods only.</li>
        <li>It does not accept items that relief camps cannot handle safely, such as used clothes and cooked food. The administrator decides this list.</li>
        <li>It never sends a camp more than the camp asked for.</li>
      </ul>
    </TextPage>
  );
}

export function Results() {
  const r = sim.repeat;
  return (
    <TextPage title={t('n.impact')}>
      <p>We compared two ways of handling the same donations, using a simulation with made-up donors, camps and needs. No real data was used.</p>
      <div className="grid-2" style={{ margin: '1.2rem 0' }}>
        <div className="card"><h3><i className="eico"><IconX size={18} /></i>Today's way</h3><p className="muted">Every donor takes whatever they have to the nearest camp.</p></div>
        <div className="card"><h3><i className="eico"><IconCheck size={18} /></i>With ReliefMatch</h3><p className="muted">Each offer is matched to a verified need first. Donors whose items are not needed are told what is.</p></div>
      </div>
      <div className="card">
        <h3>Average over {r.runs} different simulated emergencies, {sim.donors} donors each</h3>
        <div className="compare">
          <div className="compare-row"><span>Donated items that could not be used, today's way</span><div className="compare-bar"><i style={{ width: pct(r.unusableShareToday) }} /></div><b>{pct(r.unusableShareToday)}</b></div>
          <div className="compare-row"><span>Donated items that could not be used, with matching</span><div className="compare-bar"><i className="good" style={{ width: pct(r.unusableShareMatched) }} /></div><b>{pct(r.unusableShareMatched)}</b></div>
          <div className="compare-row"><span>Urgent needs filled, today's way</span><div className="compare-bar"><i style={{ width: pct(r.highPriorityCoverageToday) }} /></div><b>{pct(r.highPriorityCoverageToday)}</b></div>
          <div className="compare-row"><span>Urgent needs filled, with matching</span><div className="compare-bar"><i className="good" style={{ width: pct(r.highPriorityCoverageMatched) }} /></div><b>{pct(r.highPriorityCoverageMatched)}</b></div>
        </div>
        <p>Unusable donations fell by <b>{pct(r.averageReductionPercent)}</b> on average. In the least favourable of the {r.runs} runs the fall was {pct(r.minReductionPercent)}.</p>
      </div>
      <h2><i className="eico"><IconBox size={18} /></i>What this rests on</h2>
      <ul>
        <li>{sim.assumptions.ignoreRatePercent}% of donors ignore the advice and bring their items anyway.</li>
        <li>{sim.assumptions.switchRatePercent}% of donors who are told "not needed" come back with something that is needed.</li>
        <li>{sim.assumptions.noShowRatePercent}% of matched donors do not turn up.</li>
        <li>The offers are read by the same classifier, and placed by the same matcher, that the live system uses.</li>
      </ul>
      <h2><i className="eico"><IconAlert size={18} /></i>Where it stops working</h2>
      <p>The result depends most on how many donors follow the advice. If {sim.breakEvenIgnorePercent}% or more ignore it, the fall in unusable donations drops below 60%.</p>
      <div className="table-wrap" style={{ maxWidth: 460 }}>
        <table>
          <thead><tr><th>Donors who ignore the advice</th><th>Fall in unusable donations</th></tr></thead>
          <tbody>{sim.sensitivity.map((s) => <tr key={s.ignoreRatePercent}><td>{s.ignoreRatePercent}%</td><td>{s.reductionPercent}%</td></tr>)}</tbody>
        </table>
      </div>
      <p className="muted small" style={{ marginTop: '1rem' }}>A simulation is not a field trial. Coordinators can run it with other settings under System, Simulation.</p>
    </TextPage>
  );
}

export function Help() {
  return (
    <TextPage title={t('n.help')}>
      <h2><i className="eico"><IconHeart size={18} /></i>For donors</h2>
      <details><summary>Which items can I give?</summary><p>Food that keeps (rice, flour, dal, biscuits, baby food, milk powder, oil, drinking water), hygiene items, blankets, mats, tarpaulin, warm clothes, new clothes, medicines and first-aid kits, and a few more. Used clothes and cooked food are not accepted because camps cannot sort or store them safely.</p></details>
      <details><summary>I cannot come at my time</summary><p>Open My donations and choose "I cannot deliver this". The need opens again for another donor. You can offer again whenever you are ready.</p></details>
      <details><summary>I cannot travel to the camp</summary><p>Choose "Please pick them up" when you donate and give your address. A transport partner collects the items and you can follow the pickup in My donations.</p></details>
      <details><summary>Why was my photo sent back?</summary><p>Every photo is checked. A file that is not a picture, a blank or very dark picture, or a picture that does not show relief items is returned with the reason. Take a clear photo of the items, or type what you have instead.</p></details>
      <details><summary>My offer says "Waiting for approval"</summary><p>Your item is close to, but not the same as, what a camp asked for. A coordinator checks with the camp whether it can be used. You get a message with the answer and, if approved, your time.</p></details>
      <details><summary>I forgot my password</summary><p>Contact the relief help desk for account recovery. SMS recovery is not currently available.</p></details>
      <h2><i className="eico"><IconUsers size={18} /></i>For volunteers</h2>
      <details><summary>How do I get an account?</summary><p>Donors can choose Create account. Volunteers, coordinators and transport partners can choose their sign-in button and request an account. An administrator checks your details and approves the registration. You can sign in as soon as that is done.</p></details>
      <details><summary>What counts as proof?</summary><p>A clear photo of the camp, the empty store room, or the written request signed by the camp in-charge. The same photo cannot be used for two requests without the coordinator noticing.</p></details>
      <h2><i className="eico"><IconPhone size={18} /></i>Who can see my phone number?</h2>
      <p>Relief coordinators and administrators see it in full, so they can call you about a delivery. Camp volunteers see only the last four digits. A transport partner sees the pickup phone number for a pickup assigned to them. Nobody else sees it.</p>
      <h2><i className="eico"><IconMail size={18} /></i>Contact</h2>
      <p>District Relief Cell help desk: 1800-XXX-XXXX (placeholder for the demonstration).</p>
    </TextPage>
  );
}

export function Accessibility() {
  return (
    <TextPage title={t('n.access')}>
      <p>ReliefMatch is meant for everyone who wants to help or needs help, including people who use a screen reader, a keyboard only, large text or a small phone on a slow connection.</p>
      <h2><i className="eico"><IconCog size={18} /></i>What you can change</h2>
      <div className="card"><div className="row gap"><DisplayControls onLight /></div></div>
      <ul>
        <li><b>Language:</b> the public pages and the donor's screens are in English, Hindi and Gujarati. You can also speak or type an offer in any of the three.</li>
        <li><b>Text size:</b> three sizes. The page layout adjusts and nothing is cut off.</li>
        <li><b>High contrast:</b> black on white with clear borders and a strong focus outline. Three other colour sets are under My account.</li>
      </ul>
      <h2><i className="eico"><IconCog size={18} /></i>How it is built</h2>
      <ul>
        <li>Everything can be reached and used with a keyboard. A "Skip to main content" link is the first stop on each page, and the place you are at is always outlined.</li>
        <li>Buttons and form fields have text labels. Status is never shown by colour alone: there is always a word or an icon as well.</li>
        <li>New messages and errors are announced to screen readers.</li>
        <li>Moving elements stop if your device is set to reduce motion.</li>
        <li>Every map has the same information as a list next to it.</li>
        <li>Targets are at least 44 pixels, so they are easy to tap.</li>
        <li>Fonts are part of the site and nothing is loaded from other websites, so pages open quickly on a weak connection.</li>
      </ul>
      <h2><i className="eico"><IconClock size={18} /></i>What is not finished</h2>
      <ul>
        <li>The screens for volunteers, coordinators and administrators are in English only for now.</li>
        <li>Picking a new camp location on the map needs a pointer. As an alternative, coordinates or a map link can be pasted.</li>
        <li>Voice input depends on the browser and needs a secure (https) address.</li>
      </ul>
    </TextPage>
  );
}

export function Privacy() {
  return (
    <TextPage title={t('n.privacy')}>
      <p>This demonstration uses made-up people, camps and phone numbers. The rules below are how the system treats information.</p>
      <h2><i className="eico"><IconBook size={18} /></i>What is kept</h2>
      <ul>
        <li>For donors: name, mobile number, area and, for a pickup, the pickup address.</li>
        <li>For camps: location, headcount and the name and number of the camp in-charge.</li>
        <li>Photos sent as proof of a need or as an offer.</li>
        <li>A record of who did what and when (the audit trail).</li>
      </ul>
      <h2><i className="eico"><IconEye size={18} /></i>Who sees it</h2>
      <ul>
        <li>The live board shows needs and deliveries, never a donor's name or exact position.</li>
        <li>Coordinators and administrators see a donor's phone number. Camp volunteers see the last four digits only.</li>
        <li>A transport partner sees the address and phone number only for pickups assigned to them.</li>
        <li>In the audit trail a donor's mobile number is shortened to its last four digits.</li>
      </ul>
      <h2><i className="eico"><IconShield size={18} /></i>How it is protected</h2>
      <ul>
        <li>Every page with data needs a sign-in, and every action is checked on the server against the person's role.</li>
        <li>Passwords are stored only in scrambled form. Five wrong tries lock sign-in for that account for ten minutes.</li>
        <li>Sign-in expires after twelve hours. Switching an account off signs the person out everywhere.</li>
        <li>A need is checked by someone other than the person who posted it.</li>
        <li>Uploaded files are checked to be real pictures before they are kept.</li>
        <li>The key for the AI service is typed in by the administrator, kept on the server and never shown again.</li>
      </ul>
      <h2><i className="eico"><IconInfo size={18} /></i>A weak point you should know about</h2>
      <p>New donors choose a password. Use a strong, unique password for your account. Mobile ownership is not verified in this demonstration; production use requires phone verification and secure account recovery.</p>
    </TextPage>
  );
}
