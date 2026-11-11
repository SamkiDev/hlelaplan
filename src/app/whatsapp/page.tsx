import type { Metadata } from "next";
import Link from "next/link";
import { WhatsAppView } from "@/components/whatsapp-view";

export const metadata: Metadata = { title: "HlelaPlan · WhatsApp" };

export default function WhatsAppPage() {
  return (
    <div className="wa-page">
      <WhatsAppView />
      <div className="below">
        <Link href="/dashboard" target="_blank">Open the dashboard ↗</Link>
        <Link href="/whatsapp?clean">Hide demo buttons</Link>
      </div>
    </div>
  );
}
