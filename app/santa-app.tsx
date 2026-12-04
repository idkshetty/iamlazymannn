"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, CheckCheck, Copy, Gift, LockKeyhole, Mail, Minus, Plus, RefreshCw, ShieldCheck, Sparkles, Users, X } from "lucide-react";
import Snowfall from "./snowfall";

type Exchange = { title: string; budget: string; exchangeDate: string; note: string };
type Participant = { name: string; code: string; revealed: boolean };
type HostData = { event: Exchange; joinId: string; participants: Participant[] };
type InviteData = { name: string; event: Exchange; revealed?: boolean; recipient?: string };
type View = "home" | "create" | "host" | "invite" | "join";
type ModalKind = "how" | "privacy" | "join" | null;

async function api<T>(action: string, data: Record<string, unknown>): Promise<T> {
  let result: Response;
  try { result = await fetch("/api/exchange", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...data }), cache: "no-store" }); }
  catch { throw new Error("Can’t reach the gift vault. Check your connection and try again."); }
  const body = await result.json().catch((): { error: string } => ({ error: "The elves are temporarily offline. Please try again." })) as { error?: string };
  if (!result.ok) throw new Error(body.error || "Something went wrong. Try again.");
  return body as T;
}
const formatDate = (value: string) => new Intl.DateTimeFormat("en", { day: "numeric", month: "long", year: "numeric" }).format(new Date(`${value}T12:00:00`));
const linkFor = (kind: "host" | "invite" | "join", token: string) => `${window.location.origin}/#${kind}=${token}`;

function Santa({ small = false }: { small?: boolean }) {
  return <svg viewBox="0 0 300 320" className={small ? "santa-small" : "santa-doodle"} aria-hidden="true">
    <g stroke="#173b2d" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M91 256 76 295l29 8 28-39m52-10 18 42 31-9-22-42" fill="#173b2d" />
      <path d="M71 176Q35 187 24 235l28 12 40-40m118-37q43 6 59 43l-25 20-39-25" fill="#ff6652" />
      <path d="M23 234q-18 5-8 20l29 11q15-6 8-20m195-15q6 26 22 14l13-15q0-19-18-15" fill="#f6d591" />
      <path d="M87 159q61-31 119 4l19 98q-77 35-153-1Z" fill="#ff6652" />
      <path d="m77 232 143 0 2 20-148 2Z" fill="#173b2d" /><rect x="135" y="226" width="34" height="32" rx="3" fill="#f6dc82" />
      <path d="M89 98q-27 52 2 84 11 35 35 26 21 29 40 3 32 10 42-21 32-22 14-73Z" fill="#fffaf0" />
      <ellipse cx="152" cy="119" rx="59" ry="47" fill="#f6d591" />
      <path d="M91 90q12-69 55-71 47-7 76 54l-39-8-24-22-6 40" fill="#ff6652" />
      <circle cx="221" cy="76" r="15" fill="#fffaf0" /><rect x="80" y="77" width="127" height="24" rx="12" fill="#fffaf0" />
      <path d="m106 114 35 3-4 21q-24 6-31-12Zm51 3 36-3-2 17q-15 13-31 6Zm-16 4h17" fill="#173b2d" />
      <path d="m113 120 12 4m41-2 12-2" stroke="#fffaf0" strokeWidth="3" />
      <ellipse cx="150" cy="143" rx="12" ry="9" fill="#ff9d83" strokeWidth="3" />
      <path d="M150 151q-22-13-37 5 18 21 37 4 18 18 37-4-16-18-37-5Z" fill="#fffaf0" strokeWidth="3" />
      <path d="M139 171q12 11 24-1" fill="none" strokeWidth="3" />
      <path d="m42 183-9-14m13 5 6-16m189-8 12-10" fill="none" />
    </g>
  </svg>;
}

function Modal({ kind, close, openInvite }: { kind: ModalKind; close: () => void; openInvite: (value: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { if (kind) { ref.current?.showModal(); setError(""); } else ref.current?.close(); }, [kind]);
  return <dialog ref={ref} className="modal" onCancel={close} onClick={event => { if (event.target === ref.current) close(); }} aria-labelledby="modal-title">
    <button className="icon-button modal-close" onClick={close} aria-label="Close dialog"><X size={22} /></button>
    {kind === "how" && <><span className="eyebrow">THE EXTREMELY OFFICIAL RULEBOOK</span><h2 id="modal-title">Less admin.<br />More ho ho ho.</h2><div className="modal-steps"><p><Users /><span><strong>Get the gang together.</strong>Add everyone’s name, a budget, and gift day. Include yourself if you’re playing.</span></p><p><Sparkles /><span><strong>Let fate cook.</strong>We randomly match everyone once. No self-gifts. Everyone gives and gets one gift.</span></p><p><Mail /><span><strong>One link. Individual codes.</strong>Share the same class link with everyone. Send each person only their own private code.</span></p></div><button className="button dark full" onClick={close}>Understood. I’m festive.</button></>}
    {kind === "privacy" && <><span className="eyebrow">THE SECRET PART IS SERIOUS</span><h2 id="modal-title">Loose lips.<br />Spoiled gifts.</h2><p>Everyone uses the same class link, but each classmate also needs their private access code to see their own assignment.</p><p>The full draw stays on the server. The organizer can retrieve everyone’s codes, so keep the organizer link private. Don’t post anyone’s code in the group chat.</p><p>Assignments are saved when the exchange is created. Refreshing or reopening a code always gives the same person.</p><button className="button dark full" onClick={close}>My lips are sealed</button></>}
    {kind === "join" && <><span className="eyebrow">YOU HAVE BEEN SUMMONED</span><h2 id="modal-title">Got the class link?</h2><p>Paste the one link the organizer sent everyone. You’ll enter your name and your own private code next.</p><form onSubmit={event => { event.preventDefault(); const match = value.trim().match(/#join=([0-9a-f-]{36})$/i); if (!match) { setError("Paste the complete class link from your organizer."); return; } openInvite(match[1]); }}><label htmlFor="invite-link">The shared class link</label><input autoComplete="off" id="invite-link" value={value} onChange={e => setValue(e.target.value)} placeholder="Paste the class link here" required />{error && <p className="error" role="alert">{error}</p>}<button className="button coral full" type="submit"><LockKeyhole size={18} />Open class link</button></form></>}
  </dialog>;
}

function Home({ start, falling, squished }: { start: (button: HTMLButtonElement, figure: HTMLImageElement) => void; falling: boolean; squished: boolean }) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const figureRef = useRef<HTMLImageElement>(null);
  return <main id="main" className="disaster-home wrapper">
    <img ref={figureRef} className={"home-figure" + (squished ? " squished" : "")} src="/person-cutout.png" alt="The person standing in the field" />
    <button
      ref={buttonRef}
      type="button"
      aria-label="Start the Secret Santa draw and play the scream"
      className={"button dark dangling-button" + (falling ? " falling" : "")}
      onClick={event => { if (figureRef.current) start(event.currentTarget, figureRef.current); }}
      disabled={falling}
    >CLICK TO START</button>
  </main>;
}
function Create({ cancel, created }: { cancel: () => void; created: (token: string) => void }) {
  const [step, setStep] = useState(1);
  const [title, setTitle] = useState("");
  const [budget, setBudget] = useState("₹500");
  const [date, setDate] = useState("");
  const [note, setNote] = useState("");
  const [rawNames, setRawNames] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const names = rawNames.split(/\r?\n/).map(name => name.trim()).filter(Boolean);
  const duplicates = new Set(names.map(name => name.normalize("NFC").toLowerCase())).size !== names.length;
  async function submit(event: FormEvent) {
    event.preventDefault(); setError("");
    if (step === 1) { setStep(2); return; }
    if (names.length < 3 || names.length > 100 || duplicates) { setError(duplicates ? "Matching names detected. Add surnames or initials." : "You need between 3 and 100 classmates."); return; }
    setBusy(true);
    try { const result = await api<{ adminToken: string }>("create", { title, budget, exchangeDate: date, note, names }); created(result.adminToken); }
    catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }
  return <main id="main" className="workspace wrapper"><button className="text-button back-link" onClick={cancel}>Close setup <X size={16} /></button><div className="setup-grid"><section className="form-card"><div className="form-progress"><span className={step === 1 ? "active" : "complete"}><span>{step === 2 ? <Check size={14} /> : "1"}</span>Details</span><i /><span className={step === 2 ? "active" : ""}><span>2</span>Classmates</span></div><form onSubmit={submit}>
      {step === 1 ? <><h2>Draw details</h2><label htmlFor="title">Draw name</label><input id="title" value={title} onChange={e => setTitle(e.target.value)} maxLength={80} placeholder="Class 12B Secret Santa" required autoFocus /><div className="field-row"><div><label htmlFor="budget">Gift budget</label><input id="budget" value={budget} onChange={e => setBudget(e.target.value)} maxLength={60} placeholder="e.g. ₹500" required /></div><div><label htmlFor="date">Gift exchange day</label><input id="date" type="date" value={date} onChange={e => setDate(e.target.value)} required /></div></div><label htmlFor="note">Message <span>(optional)</span></label><textarea id="note" rows={3} value={note} onChange={e => setNote(e.target.value)} maxLength={500} placeholder="Optional message" /><button className="button dark full" type="submit">Next <Users size={19} /></button></> : <><h2>Add classmates</h2><label htmlFor="names">The class list <span>{names.length} / 100 people</span></label><textarea id="names" className="names-input" rows={8} value={rawNames} onChange={e => setRawNames(e.target.value)} maxLength={6200} placeholder={"One name per line"} required autoFocus />{duplicates && <p className="error" role="alert">Two names match. Add an initial or surname.</p>}<div className="form-actions"><button className="button light" type="button" onClick={() => setStep(1)} disabled={busy}>Back</button><button className="button coral" type="submit" disabled={busy || names.length < 3 || names.length > 100 || duplicates}><Sparkles size={18} />{busy ? "Shuffling…" : "Make the secret draw"}</button></div></>}
      {error && <p className="error" role="alert">{error}</p>}
    </form></section></div></main>;
}

function EventFacts({ event }: { event: Exchange }) { return <div className="event-facts"><div><span>THE BUDGET</span><strong>{event.budget}</strong></div><div><span>GIFT DAY</span><strong>{formatDate(event.exchangeDate)}</strong></div></div>; }

function Host({ data, token, reload, refreshing }: { data: HostData; token: string; reload: () => void; refreshing: boolean }) {
  const [copied, setCopied] = useState("");
  const [copyError, setCopyError] = useState("");
  const [query, setQuery] = useState("");
  async function copy(value: string, key: string) {
    try { await navigator.clipboard.writeText(value); setCopied(key); setCopyError(""); }
    catch { setCopyError("Clipboard unavailable. Select the text and copy it manually."); }
  }
  const opened = data.participants.filter(person => person.revealed).length;
  const classLink = linkFor("join", data.joinId);
  const visiblePeople = data.participants.filter(person => person.name.toLowerCase().includes(query.toLowerCase()));
  return <main id="main" className="workspace wrapper">
    <div className="dashboard-heading"><div><span className="eyebrow">THE DRAW IS LOCKED IN</span><h1>{data.event.title}</h1><p>Names shuffled. Secrets sealed. Your work here is almost done.</p></div><div className="locked-badge"><CheckCheck size={22} />OFFICIALLY FESTIVE</div></div>
    <div className="dashboard-grid">
      <section className="panel invite-panel">
        <div className="panel-heading"><div><h2>Same link for the whole class!</h2><p>Share this in the class chat. Everyone opens the same page.</p></div><button className="icon-button" aria-label="Refresh reveal status" onClick={reload} disabled={refreshing}><RefreshCw size={19} className={refreshing ? "spinning" : ""} /></button></div>
        <div className="class-link-card"><label htmlFor="shared-link">THE ONE CLASS LINK</label><div className="class-link-action"><input id="shared-link" readOnly value={classLink} onFocus={e => e.target.select()} /><button className="button coral" onClick={() => copy(classLink, "class-link")}>{copied === "class-link" ? <Check size={17} /> : <Copy size={17} />}{copied === "class-link" ? "Copied!" : "Copy class link"}</button></div><p>After opening it, everyone enters their name and their own private code.</p></div>
        <div className="code-list-heading"><h3>And now, hush-hush codes.</h3><label className="sr-only" htmlFor="search">Find a classmate</label><input id="search" type="search" placeholder="Find a classmate…" value={query} onChange={e => setQuery(e.target.value)} /></div>
        <div className="invite-list">{visiblePeople.map((person, index) => <div className="invite-row" key={person.code}><span className={"avatar avatar-" + (index % 4)}>{person.name.slice(0, 1).toUpperCase()}</span><div className="invite-info"><strong>{person.name}</strong><span className={person.revealed ? "opened" : ""}>{person.revealed ? "Secret revealed" : "Still a mystery"}</span><input aria-label={"Private access code for " + person.name} readOnly value={person.code} onFocus={e => e.target.select()} /></div><button className="button mini light" onClick={() => copy(person.code, person.code)} aria-label={"Copy private code for " + person.name}>{copied === person.code ? <Check size={16} /> : <Copy size={16} />}<span>{copied === person.code ? "Copied" : "Copy code"}</span></button></div>)}{visiblePeople.length === 0 && <p className="empty-search">No classmates by that name.</p>}</div>
        {copyError && <p className="error" role="alert">{copyError}</p>}
        <p className="panel-foot"><LockKeyhole size={15} />Post the shared link. Send each secret code privately.</p>
      </section>
      <aside className="dashboard-sidebar">
        <section className="panel host-key"><span className="eyebrow"><LockKeyhole size={15} /> FOR YOUR EYES ONLY</span><h3>Save your host link.</h3><p>This is your way back here. Keep it private so the full class list stays secret.</p><input aria-label="Your private organizer link" readOnly value={linkFor("host", token)} onFocus={e => e.target.select()} /><button className="button dark full" onClick={() => copy(linkFor("host", token), "host")}>{copied === "host" ? <Check size={17} /> : <Copy size={17} />}{copied === "host" ? "Host link copied" : "Copy my host link"}</button></section>
        <section className="panel event-summary"><div className="reveal-count"><strong>{opened}<span>/{data.participants.length}</span></strong><span>secrets revealed</span></div><div className="progress-track"><div style={{ width: Math.round(opened / data.participants.length * 100) + "%" }} /></div><EventFacts event={data.event} />{data.event.note && <div className="event-note"><span>THE MEMO</span><p>{data.event.note}</p></div>}</section>
      </aside>
    </div>
  </main>;
}

function Join({ exchangeId }: { exchangeId: string }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [result, setResult] = useState<InviteData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const answer = await api<InviteData>("join", { exchangeId, name, code });
      setResult(answer);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (result) return <main id="main" className="reveal-page wrapper"><span className="eyebrow">{result.event.title}</span><h1>Hey, {result.name}.<br /><span>Your assignment has been delivered.</span></h1><div className="reveal-card is-revealed"><span className="card-corner">✳</span><span className="eyebrow">YOU’RE THE SECRET SANTA FOR</span><div className="confetti" aria-hidden="true">✳ <span>✦</span> ✳ <span>✦</span></div><h2 className="recipient-name" aria-live="polite">{result.recipient}</h2><p>Act natural. You know absolutely nothing.</p><div className="reveal-card-bottom"><LockKeyhole size={14} />Same person whenever you use your code again.</div></div><div className="reveal-details"><EventFacts event={result.event} />{result.event.note && <div className="event-note"><span>A NOTE FROM YOUR ORGANIZER</span><p>{result.event.note}</p></div>}</div><p className="privacy-reminder">Keep your personal code private. It opens your assignment whenever you need it.</p></main>;
  return <main id="main" className="reveal-page wrapper"><span className="eyebrow">THE CLASS LINK IS WORKING</span><h1>Identify yourself.<br /><span>Santa’s security is… a little weird.</span></h1><p className="reveal-intro">Enter your name from the class list and the private code your organizer sent just to you.</p><section className="join-card"><form onSubmit={submit}><label htmlFor="join-name">Your name on the class list</label><input autoComplete="name" autoCapitalize="words" id="join-name" value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="e.g. Diya Patel" required /><label htmlFor="join-code">Your personal secret code</label><input id="join-code" className="code-entry" autoComplete="off" autoCapitalize="none" spellCheck={false} value={code} onChange={e => setCode(e.target.value.trim())} maxLength={22} minLength={22} pattern="[A-Za-z0-9_-]{22}" placeholder="Your 22-character code" required /><p className="join-hint"><LockKeyhole size={16} />The class link is shared. Your code is the private bit.</p>{error && <p className="error" role="alert">{error}</p>}<button className="button coral full" type="submit" disabled={busy}><Gift size={19} />{busy ? "Consulting the naughty list…" : "Reveal my person"}</button></form></section><p className="privacy-reminder">Your assignment is locked in. No rerolls, and only your private code opens it again.</p></main>;
}
function Invite({ data, token }: { data: InviteData; token: string }) {
  const [recipient, setRecipient] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function reveal() {
    setBusy(true); setError("");
    try { const result = await api<InviteData>("reveal", { token }); setRecipient(result.recipient!); }
    catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }
  return <main id="main" className="reveal-page wrapper"><span className="eyebrow">{data.event.title}</span><h1>Hey, {data.name}.<br /><span>You’re on the nice-ish list.</span></h1><p className="reveal-intro">{recipient ? "You have one job. Make their day." : "A top-secret gifting mission has your name on it."}</p><div className={`reveal-card ${recipient ? "is-revealed" : ""}`}><span className="card-corner">✦</span><span className="eyebrow">{recipient ? "YOU’RE THE SECRET SANTA FOR" : "CONFIDENTIAL • NO SNOOPING"}</span>{recipient ? <><div className="confetti" aria-hidden="true">✳ <span>✦</span> ✳ <span>✦</span></div><h2 className="recipient-name" aria-live="polite">{recipient}</h2><p>Act natural. You know absolutely nothing.</p><button className="button dark" onClick={() => setRecipient(null)}><LockKeyhole size={17} />Hide my person</button></> : <><div className="sealed-gift"><Gift size={75} strokeWidth={1.6} /><span>?</span></div><h2>{data.revealed ? "Your secret is still here." : "Your person awaits."}</h2><p>Shoulder-check first. There are snitches everywhere.</p><button className="button coral" onClick={reveal} disabled={busy}><Sparkles size={18} />{busy ? "Opening the vault…" : "Reveal my person"}</button></>}{error && <p className="error" role="alert">{error}</p>}<div className="reveal-card-bottom"><LockKeyhole size={14} />Same person every time. Fate doesn’t do refunds.</div></div><div className="reveal-details"><EventFacts event={data.event} />{data.event.note && <div className="event-note"><span>A NOTE FROM YOUR ORGANIZER</span><p>{data.event.note}</p></div>}</div><p className="privacy-reminder">Keep this invite private. Anyone with your link can open your assignment.</p></main>;
}

export default function SantaApp() {
  const [view, setView] = useState<View>("home");
  const [modal, setModal] = useState<ModalKind>(null);
  const [token, setToken] = useState("");
  const [data, setData] = useState<HostData | InviteData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const impactSequenceRef = useRef<HTMLAudioElement>(null);
  const [buttonFalling, setButtonFalling] = useState(false);
  const [personSquished, setPersonSquished] = useState(false);
  const chaosGateRef = useRef({ landed: false, soundFinished: false, navigated: false });
  useEffect(() => {
    function sync() {
      const fragment = window.location.hash.slice(1);
      const match = fragment.match(/^(host|invite)=([A-Za-z0-9_-]{43})$/);
      const joinMatch = fragment.match(/^join=([0-9a-f-]{36})$/i);
      setError(""); setData(null);
      if (match) { setView(match[1] as View); setToken(match[2]); }
      else if (joinMatch) { setView("join"); setToken(joinMatch[1]); }
      else if (fragment === "create") { setView("create"); setToken(""); }
      else { setView("home"); setToken(""); if (fragment) setError("That link looks incomplete. Ask your organizer for the full invite."); }
      window.scrollTo({ top: 0 });
    }
    sync(); window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  useEffect(() => {
    if ((view !== "host" && view !== "invite") || !token) return;
    let active = true; setLoading(true); setError("");
    api<HostData | InviteData>(view === "host" ? "organizer" : "peek", { token }).then(value => { if (active) setData(value); }).catch(error => { if (active) setError(error.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [view, token, revision]);
  function navigate(fragment: string) {
    if (fragment === "") { setButtonFalling(false); setPersonSquished(false); }
    window.location.hash = fragment;
  }
  function finishChaosIfReady() {
    const gate = chaosGateRef.current;
    if (gate.landed && gate.soundFinished && !gate.navigated) {
      gate.navigated = true;
      navigate("create");
    }
  }
  function handleButtonLanded() {
    const gate = chaosGateRef.current;
    if (gate.landed) return;
    gate.landed = true;
    setPersonSquished(true);
    const impactSequence = impactSequenceRef.current;
    if (impactSequence) {
      impactSequence.currentTime = 0;
      const playback = impactSequence.play();
      if (playback) void playback.catch(handleScreamFinished);
      else handleScreamFinished();
    } else handleScreamFinished();
    finishChaosIfReady();
  }
  function handleScreamFinished() {
    chaosGateRef.current.soundFinished = true;
    finishChaosIfReady();
  }
  function startChaos(button: HTMLButtonElement, figure: HTMLImageElement) {
    if (buttonFalling) return;
    const buttonRect = button.getBoundingClientRect();
    const figureRect = figure.getBoundingClientRect();
    const impactY = figureRect.bottom - figureRect.height * 0.5 - (buttonRect.top + buttonRect.height / 2);
    chaosGateRef.current = { landed: false, soundFinished: false, navigated: false };
    setButtonFalling(true);
    setPersonSquished(false);
    button.style.transform = "translate3d(0, 0, 0)";
    const dropDistance = Math.max(0, impactY);
    const gravity = 1800;
    const fallDuration = Math.sqrt((2 * dropDistance) / gravity);
    const fallStartedAt = performance.now();

    function advanceFall(now: number) {
      const elapsed = Math.max(0, (now - fallStartedAt) / 1000);
      const traveled = Math.min(dropDistance, 0.5 * gravity * elapsed * elapsed);
      button.style.transform = `translate3d(0, ${traveled}px, 0)`;
      if (elapsed < fallDuration) window.requestAnimationFrame(advanceFall);
      else {
        button.style.transform = `translate3d(0, ${dropDistance}px, 0)`;
        handleButtonLanded();
      }
    }
    window.requestAnimationFrame(advanceFall);
  }
  return <>{view !== "home" && <a className="skip-link" href="#main">Skip to content</a>}<header className={"header wrapper" + (view === "home" ? " home-header" : "")}><a href="/" className={"brand" + (view === "home" ? " home-title" : "")} onClick={event => { if (view === "home" && buttonFalling) event.preventDefault(); }} aria-label="Home">i am too lazy to think of a name</a><nav aria-label="Main navigation"><button className="nav-link" onClick={() => setModal("how")}>how it works??</button><button className="nav-link" onClick={() => setModal("privacy")}>privacy (ugh)</button><button className="nav-link" onClick={() => navigate("create")} disabled={view === "home" && buttonFalling}>make new draw</button></nav></header>
    {view === "home" && <Home start={startChaos} falling={buttonFalling} squished={personSquished} />}
    {view === "create" && <Create cancel={() => navigate("")} created={key => navigate(`host=${key}`)} />}
    {(view === "host" || view === "invite") && !data && <main id="main" className="loading-page wrapper">{loading ? <><Gift className="bobbing" size={48} /><h1>Checking the nice list…</h1><p role="status">Opening your private link.</p></> : <><LockKeyhole size={48} /><h1>Hold up, Santa.</h1><p className="error" role="alert">{error}</p><button className="button dark" onClick={() => setRevision(value => value + 1)}>Try again</button><button className="text-button" onClick={() => setModal("join")}>Try a different invite</button></>}</main>}
    {view === "host" && data && "participants" in data && <Host data={data} token={token} reload={() => setRevision(value => value + 1)} refreshing={loading} />}
    {view === "host" && data && error && <p className="error wrapper" role="alert">{error}</p>}
    {view === "invite" && data && "name" in data && <Invite key={token} data={data} token={token} />}
    {view === "join" && token && <Join exchangeId={token} />}
    <audio ref={impactSequenceRef} src="/impact-and-scream.m4a" preload="auto" aria-hidden="true" onEnded={handleScreamFinished} />
    <Snowfall />
    <Modal kind={modal} close={() => setModal(null)} openInvite={key => { setModal(null); navigate(`join=${key}`); }} />
  </>;
}
