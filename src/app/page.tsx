import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { NavigationIcon } from "@/components/icons";

export default function Home() {
  return (
    <main className="welcome">
      <header className="welcome-header">
        <Link className="brand brand-link" href="/" aria-label="HlelaPlan home"><BrandMark size={64} /><strong>HlelaPlan</strong></Link>
        <span className="environment-label">Local demo · fictional data</span>
      </header>
      <section className="welcome-main" aria-labelledby="welcome-title">
        <div className="welcome-intro">
          <h1 id="welcome-title">Your shop,<br />in order.</h1>
          <p>Keep track of what sold, what’s on the shelf and who still owes you.</p>
          <Link className="btn primary welcome-action" href="/dashboard">Open your shop <span aria-hidden="true">→</span></Link>
          <p className="welcome-detail">Explore Thandi’s fictional shop. Every update stays in this local rehearsal.</p>
        </div>
        <div className="welcome-tasks">
          <h2>A clear place for the day’s work.</h2>
          <ul>
            <li><NavigationIcon name="stock" /><div><strong>Stock & sales</strong><p>Record quantities and see what remains.</p></div></li>
            <li><NavigationIcon name="credit" /><div><strong>Credit book</strong><p>Keep customer balances separate from cash received.</p></div></li>
            <li><NavigationIcon name="permissions" /><div><strong>Reminders you review</strong><p>Check the exact draft before approving it. Customer delivery is unavailable.</p></div></li>
          </ul>
          <Link className="welcome-chat-link" href="/whatsapp"><NavigationIcon name="chat" /><span>Or open the shop chat</span><span aria-hidden="true">→</span></Link>
        </div>
      </section>
      <footer className="welcome-footer"><p>This demo uses a rule-based assistant and in-memory records. Grok and customer WhatsApp delivery are not connected in this local setup.</p></footer>
    </main>
  );
}
