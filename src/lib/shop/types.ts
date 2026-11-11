/** All money is stored as whole cents to avoid rounding errors. */
export type Cents = number;

export interface Shop {
  id: string;
  name: string;
  ownerName: string;
  location: string;
  hasFridge: boolean;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  shortName: string;
  sellCents: Cents;
  costCents: Cents;
  stock: number;
  minStock: number;
}

export interface Customer {
  id: string;
  name: string;
}

/** Positive amount = customer took goods on credit. Negative = customer paid back. */
export interface CreditEntry {
  id: string;
  customerId: string;
  amountCents: Cents;
  description: string;
  createdAt: string;
}

export type SaleSource = "cash" | "credit" | "count";

export interface Sale {
  id: string;
  productId: string;
  qty: number;
  unitCents: Cents;
  unitCostCents: Cents;
  source: SaleSource;
  customerId: string | null;
  createdAt: string;
}

export interface Payment {
  id: string;
  customerId: string;
  amountCents: Cents;
  createdAt: string;
}

export type ReminderStatus = "draft" | "approved";

export interface Reminder {
  id: string;
  customerId: string;
  text: string;
  status: ReminderStatus;
  createdAt: string;
}

export interface PowerAlert {
  id: string;
  startsAt: string;
  endsAt: string;
  kind: string;
  simulated: boolean;
  createdAt: string;
}

export interface AuditEntry {
  id: string;
  tool: string;
  note: string;
  createdAt: string;
}

/** One step the agent took (shown under messages as "Agent steps"). */
export interface TraceStep {
  name: string;
  ok: boolean;
  /** A step the owner did themselves, e.g. approving a reminder. */
  human?: boolean;
}

/** The WhatsApp conversation, shared by the phone view and the dashboard. */
export interface ChatMessage {
  id: string;
  from: "owner" | "agent";
  text: string;
  trace: TraceStep[];
  /** True when the agent started the conversation by itself (autopilot). */
  proactive: boolean;
  createdAt: string;
}

/** A decision the autopilot made on its own: what it noticed, why, and what it did. */
export interface AgentEvent {
  id: string;
  trigger: string;
  reasoning: string;
  actions: string[];
  createdAt: string;
}

/** Authority: what HlelaPlan may do on its own. The owner changes these on the dashboard. */
export interface Settings {
  morningBriefing: boolean;
  overdueReminders: boolean;
  /** Off by default: reminders wait for the owner's OK. */
  autoApproveReminders: boolean;
  powerWarnings: boolean;
  closingCashup: boolean;
  /** A debt counts as overdue after this many days. */
  overdueDays: number;
}

export const DEFAULT_SETTINGS: Settings = {
  morningBriefing: true,
  overdueReminders: true,
  autoApproveReminders: false,
  powerWarnings: true,
  closingCashup: true,
  overdueDays: 7,
};

/** Everything the shop actions need to read, loaded in one go. Sales cover the last 8 days. */
export interface Snapshot {
  shop: Shop;
  products: Product[];
  customers: Customer[];
  creditEntries: CreditEntry[];
  sales: Sale[];
  payments: Payment[];
  reminders: Reminder[];
  powerAlerts: PowerAlert[];
  audit: AuditEntry[];
  agentEvents: AgentEvent[];
  settings: Settings;
  /** The shop's current time: the demo clock if it's set, otherwise real time. */
  now: string;
  /** Set when the demo clock is in use. */
  demoClock: string | null;
}

/** What a write action wants to change. A store applies it all at once, or none of it. */
export interface Changes {
  stockDeltas: { productId: string; delta: number }[];
  customers: Customer[];
  sales: Sale[];
  creditEntries: CreditEntry[];
  payments: Payment[];
  reminders: Reminder[];
  reminderStatus: { id: string; status: ReminderStatus }[];
  powerAlerts: PowerAlert[];
  audit: AuditEntry[];
  agentEvents: AgentEvent[];
}

export type ActionResult<T = unknown> =
  | { ok: true; data: T; changes?: Changes }
  | { ok: false; error: string };

export interface ShopStore {
  readonly kind: "memory" | "supabase";
  load(): Promise<Snapshot>;
  /** Applies changes atomically. A repeated requestId is ignored (safe retries). */
  apply(changes: Changes, requestId?: string): Promise<{ duplicate: boolean }>;
  /** Wipes the shop, reloads the demo data and sets the demo clock to the given time (or real time). */
  reset(demoClock?: string | null): Promise<void>;
  /** Set or clear (null) the demo clock. */
  setDemoClock(iso: string | null): Promise<void>;
  updateSettings(patch: Partial<Settings>): Promise<Settings>;
  addMessages(messages: ChatMessage[]): Promise<void>;
  /** Most recent messages, oldest first. */
  listMessages(limit?: number): Promise<ChatMessage[]>;
}
