import type { Metadata } from "next";
import { DashboardApp } from "@/components/dashboard";

export const metadata: Metadata = { title: "HlelaPlan · Dashboard" };

export default function DashboardPage() {
  return <DashboardApp />;
}
