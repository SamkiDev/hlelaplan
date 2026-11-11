import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { buildSeed, DEMO_SHOP_ID } from "./seed";
import { DEFAULT_SETTINGS, type ChatMessage, type Changes, type Settings, type ShopStore, type Snapshot } from "./types";

/**
 * Supabase (Postgres) store. Server-only: it uses the service role key.
 * Writes go through the apply_changes database function so each action is one transaction.
 */
export class SupabaseStore implements ShopStore {
  readonly kind = "supabase" as const;
  private db: SupabaseClient;

  constructor(url: string, serviceKey: string, private shopId = DEMO_SHOP_ID) {
    this.db = createClient(url, serviceKey, { auth: { persistSession: false } });
  }

  private async q<T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
    const { data, error } = await p;
    if (error) throw new Error(error.message);
    return data as T;
  }

  async load(): Promise<Snapshot> {
    const shopId = this.shopId;
    const shops = await this.q<Record<string, unknown>[]>(this.db.from("shops").select("*").eq("id", shopId));
    if (!shops.length) {
      // First run on a new database: seed the demo shop once.
      await this.reset();
      return this.load();
    }
    const since = new Date(Date.now() - 9 * 86_400_000).toISOString();
    const s = shops[0] as Row;
    const now: string = s.demo_clock ? new Date(s.demo_clock).toISOString() : new Date().toISOString();
    const [products, customers, credit, sales, payments, reminders, alerts, audit, events] = await Promise.all([
      this.q<Row[]>(this.db.from("products").select("*").eq("shop_id", shopId).order("name")),
      this.q<Row[]>(this.db.from("customers").select("*").eq("shop_id", shopId)),
      this.q<Row[]>(this.db.from("credit_entries").select("*").eq("shop_id", shopId)),
      this.q<Row[]>(this.db.from("sales").select("*").eq("shop_id", shopId).gte("created_at", since)),
      this.q<Row[]>(this.db.from("payments").select("*").eq("shop_id", shopId).gte("created_at", since)),
      this.q<Row[]>(this.db.from("reminders").select("*").eq("shop_id", shopId).order("created_at", { ascending: false }).limit(20)),
      this.q<Row[]>(this.db.from("power_alerts").select("*").eq("shop_id", shopId).gte("created_at", since)),
      this.q<Row[]>(this.db.from("audit_log").select("*").eq("shop_id", shopId).order("created_at", { ascending: false }).limit(50)),
      this.q<Row[]>(this.db.from("agent_events").select("*").eq("shop_id", shopId).gte("created_at", since).order("created_at")),
    ]);
    return {
      shop: { id: s.id, name: s.name, ownerName: s.owner_name, location: s.location, hasFridge: s.has_fridge },
      products: products.map((p) => ({ id: p.id, slug: p.slug, name: p.name, shortName: p.short_name, sellCents: p.sell_cents, costCents: p.cost_cents, stock: p.stock, minStock: p.min_stock })),
      customers: customers.map((c) => ({ id: c.id, name: c.name })),
      creditEntries: credit.map((e) => ({ id: e.id, customerId: e.customer_id, amountCents: e.amount_cents, description: e.description, createdAt: e.created_at })),
      sales: sales.map((x) => ({ id: x.id, productId: x.product_id, qty: x.qty, unitCents: x.unit_cents, unitCostCents: x.unit_cost_cents, source: x.source, customerId: x.customer_id, createdAt: x.created_at })),
      payments: payments.map((p) => ({ id: p.id, customerId: p.customer_id, amountCents: p.amount_cents, createdAt: p.created_at })),
      reminders: reminders.map((r) => ({ id: r.id, customerId: r.customer_id, text: r.text, status: r.status, createdAt: r.created_at })),
      powerAlerts: alerts.map((a) => ({ id: a.id, startsAt: a.starts_at, endsAt: a.ends_at, kind: a.kind, simulated: a.simulated, createdAt: a.created_at })),
      audit: audit.map((a) => ({ id: a.id, tool: a.tool, note: a.note, createdAt: a.created_at })),
      agentEvents: events.map((e) => ({ id: e.id, trigger: e.trigger, reasoning: e.reasoning, actions: e.actions ?? [], createdAt: e.created_at })),
      settings: { ...DEFAULT_SETTINGS, ...(s.settings ?? {}) },
      now,
      demoClock: s.demo_clock ? now : null,
    };
  }

  async setDemoClock(iso: string | null): Promise<void> {
    await this.q(this.db.from("shops").update({ demo_clock: iso }).eq("id", this.shopId));
  }

  async updateSettings(patch: Partial<Settings>): Promise<Settings> {
    const rows = await this.q<Row[]>(this.db.from("shops").select("settings").eq("id", this.shopId));
    const next = { ...DEFAULT_SETTINGS, ...(rows[0]?.settings ?? {}), ...patch };
    await this.q(this.db.from("shops").update({ settings: next }).eq("id", this.shopId));
    return next;
  }

  async addMessages(messages: ChatMessage[]): Promise<void> {
    if (!messages.length) return;
    await this.q(
      this.db.from("chat_messages").insert(
        messages.map((m) => ({ id: m.id, shop_id: this.shopId, sender: m.from, text: m.text, trace: m.trace, proactive: m.proactive, created_at: m.createdAt })),
      ),
    );
  }

  async listMessages(limit = 100): Promise<ChatMessage[]> {
    const rows = await this.q<Row[]>(
      this.db.from("chat_messages").select("*").eq("shop_id", this.shopId).order("seq", { ascending: false }).limit(limit),
    );
    return rows.reverse().map((m) => ({ id: m.id, from: m.sender, text: m.text, trace: m.trace ?? [], proactive: m.proactive, createdAt: m.created_at }));
  }

  async apply(changes: Changes, requestId?: string): Promise<{ duplicate: boolean }> {
    const payload = {
      stock_deltas: changes.stockDeltas.map((d) => ({ product_id: d.productId, delta: d.delta })),
      customers: changes.customers.map((c) => ({ id: c.id, name: c.name })),
      sales: changes.sales.map((s) => ({ id: s.id, product_id: s.productId, qty: s.qty, unit_cents: s.unitCents, unit_cost_cents: s.unitCostCents, source: s.source, customer_id: s.customerId, created_at: s.createdAt })),
      credit_entries: changes.creditEntries.map((e) => ({ id: e.id, customer_id: e.customerId, amount_cents: e.amountCents, description: e.description, created_at: e.createdAt })),
      payments: changes.payments.map((p) => ({ id: p.id, customer_id: p.customerId, amount_cents: p.amountCents, created_at: p.createdAt })),
      reminders: changes.reminders.map((r) => ({ id: r.id, customer_id: r.customerId, text: r.text, status: r.status, created_at: r.createdAt })),
      reminder_status: changes.reminderStatus,
      power_alerts: changes.powerAlerts.map((a) => ({ id: a.id, starts_at: a.startsAt, ends_at: a.endsAt, kind: a.kind, simulated: a.simulated, created_at: a.createdAt })),
      audit: changes.audit.map((a) => ({ id: a.id, tool: a.tool, note: a.note, created_at: a.createdAt })),
      agent_events: changes.agentEvents.map((e) => ({ id: e.id, trigger: e.trigger, reasoning: e.reasoning, actions: e.actions, created_at: e.createdAt })),
    };
    const data = await this.q<{ duplicate: boolean }>(
      this.db.rpc("apply_changes", { p_shop: this.shopId, p_request: requestId ?? null, p_changes: payload }),
    );
    return { duplicate: Boolean(data?.duplicate) };
  }

  /** Wipes this shop's data and loads Thandi's demo shop again. */
  /**
   * Clears this shop's data and loads Thandi's demo shop again. The shop row itself is kept
   * (upserted, never deleted), so a dashboard refresh in the middle of a reset can't mistake the
   * shop for missing and seed a second copy on live time.
   */
  async reset(demoClock: string | null = null): Promise<void> {
    const shopId = this.shopId;
    const seed = buildSeed();
    await this.q(
      this.db.from("shops").upsert({ id: shopId, name: seed.shop.name, owner_name: seed.shop.ownerName, location: seed.shop.location, has_fridge: seed.shop.hasFridge, demo_clock: demoClock, settings: {} }),
    );
    // Children before parents, because of the foreign keys.
    for (const table of ["reminders", "payments", "credit_entries", "sales", "audit_log", "power_alerts", "agent_events", "chat_messages", "processed_requests", "customers", "products"]) {
      await this.q(this.db.from(table).delete().eq("shop_id", shopId));
    }
    await this.q(this.db.from("products").insert(seed.products.map((p) => ({ id: p.id, shop_id: shopId, slug: p.slug, name: p.name, short_name: p.shortName, sell_cents: p.sellCents, cost_cents: p.costCents, stock: p.stock, min_stock: p.minStock }))));
    await this.q(this.db.from("customers").insert(seed.customers.map((c) => ({ id: c.id, shop_id: shopId, name: c.name }))));
    await this.q(this.db.from("credit_entries").insert(seed.creditEntries.map((e) => ({ id: e.id, shop_id: shopId, customer_id: e.customerId, amount_cents: e.amountCents, description: e.description, created_at: e.createdAt }))));
    await this.q(this.db.from("sales").insert(seed.sales.map((s) => ({ id: s.id, shop_id: shopId, product_id: s.productId, qty: s.qty, unit_cents: s.unitCents, unit_cost_cents: s.unitCostCents, source: s.source, customer_id: s.customerId, created_at: s.createdAt }))));
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
