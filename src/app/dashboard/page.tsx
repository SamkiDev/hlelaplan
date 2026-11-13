import type { Metadata } from "next";
import { DashboardApp } from "@/components/dashboard";
import "./platform.css";

export const metadata: Metadata = { title: "HlelaPlan · Dashboard" };

export default function DashboardPage() {
  return <DashboardApp />;
}
