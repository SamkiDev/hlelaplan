import Link from "next/link";

/** Start page: pick a view. For the demo, open both in separate windows (or the WhatsApp view on a phone). */
export default function Home() {
  return (
    <main className="home">
      <div className="brand">
        <div className="mark" aria-hidden="true">H</div>
        <div>
          <h1>Hlela<span>Plan</span></h1>
          <p>Your business, in order.</p>
        </div>
      </div>
      <div className="beads" aria-hidden="true" style={{ marginBottom: 0 }} />
      <div className="views">
        <Link className="view" href="/whatsapp" target="_blank">
          <b>WhatsApp view</b>
          <span>The shop owner&apos;s phone. Thandi chats with HlelaPlan, and HlelaPlan messages her by itself when something needs attention.</span>
          <span className="go">Open WhatsApp view ↗</span>
        </Link>
        <Link className="view" href="/dashboard" target="_blank">
          <b>Dashboard</b>
          <span>The web app. Stock, credit book, cash-up and the autopilot log update live, plus the demo clock that drives the day.</span>
          <span className="go">Open dashboard ↗</span>
        </Link>
      </div>
      <p style={{ color: "var(--muted)", fontSize: 14, margin: 0 }}>
        Demo tip: put the two windows side by side, or open the WhatsApp view on a phone. Press Reset demo on the dashboard, then jump the clock to 07:00.
      </p>
    </main>
  );
}
