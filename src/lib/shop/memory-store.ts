import { buildSeed } from "./seed";
import type { ChatMessage, Changes, Settings, ShopStore, Snapshot } from "./types";

/**
 * In-memory store for local development, tests and an offline demo.
 * Data resets when the server restarts. Don't use it on Vercel: each serverless
 * instance would have its own copy. Use Supabase there.
 */
export class MemoryStore implements ShopStore {
  readonly kind = "memory" as const;
  private state: Snapshot;
  private seen = new Set<string>();
  private messages: ChatMessage[] = [];
  private demoClock: string | null = null;
  private clock: () => Date;

  constructor(clock: () => Date = () => new Date()) {
    this.clock = clock;
    this.state = buildSeed(clock());
  }

  async load(): Promise<Snapshot> {
    const now = this.demoClock ?? this.clock().toISOString();
    return structuredClone({ ...this.state, now, demoClock: this.demoClock });
  }

  async apply(changes: Changes, requestId?: string): Promise<{ duplicate: boolean }> {
    if (requestId && this.seen.has(requestId)) return { duplicate: true };
    // Check every stock change first so it's all or nothing, like a database transaction.
    const next = new Map(this.state.products.map((p) => [p.id, p.stock]));
    for (const d of changes.stockDeltas) {
      if (!next.has(d.productId)) throw new Error(`Unknown product ${d.productId}`);
      next.set(d.productId, next.get(d.productId)! + d.delta);
    }
    for (const [, stock] of next) if (stock < 0) throw new Error("Stock cannot go below zero");

    if (requestId) this.seen.add(requestId);
    const s = this.state;
    s.products.forEach((p) => (p.stock = next.get(p.id)!));
    s.customers.push(...changes.customers);
    s.sales.push(...changes.sales);
    s.creditEntries.push(...changes.creditEntries);
    s.payments.push(...changes.payments);
    s.reminders.push(...changes.reminders);
    for (const u of changes.reminderStatus) {
      const r = s.reminders.find((x) => x.id === u.id);
      if (r) r.status = u.status;
    }
    s.powerAlerts.push(...changes.powerAlerts);
    s.agentEvents.push(...changes.agentEvents);
    s.audit.unshift(...[...changes.audit].reverse());
    s.audit = s.audit.slice(0, 100);
    return { duplicate: false };
  }

  async reset(demoClock: string | null = null): Promise<void> {
    this.state = buildSeed(this.clock());
    this.seen.clear();
    this.messages = [];
    this.demoClock = demoClock;
  }

  async setDemoClock(iso: string | null): Promise<void> {
    this.demoClock = iso;
  }

  async updateSettings(patch: Partial<Settings>): Promise<Settings> {
    this.state.settings = { ...this.state.settings, ...patch };
    return { ...this.state.settings };
  }

  async addMessages(messages: ChatMessage[]): Promise<void> {
    this.messages.push(...structuredClone(messages));
    this.messages = this.messages.slice(-200);
  }

  async listMessages(limit = 100): Promise<ChatMessage[]> {
    return structuredClone(this.messages.slice(-limit));
  }
}
