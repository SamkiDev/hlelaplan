import type { Metadata } from "next";
import Link from "next/link";
import { WhatsAppView } from "@/components/whatsapp-view";

export const metadata: Metadata = { title: "HlelaPlan · Shop chat" };

export default function WhatsAppPage() {
  return (
    <div className="wa-page">
      <WhatsAppView />
      <div className="below">
        <Link href="/dashboard">Back to your shop</Link>
        <Link href="/">HlelaPlan home</Link>
      </div>
    </div>
  );
}
