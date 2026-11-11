-- HlelaPlan database schema for Supabase (Postgres).
-- Run this once in the Supabase SQL editor. The app seeds Thandi's demo shop on first load.
-- Money is stored as whole cents (integers) to avoid rounding errors.

create table if not exists shops (
  id uuid primary key,
  name text not null,
  owner_name text not null,
  location text not null,
  has_fridge boolean not null default false,
  demo_clock timestamptz,                               -- set while the demo clock is in use
  created_at timestamptz not null default now()
);
alter table shops add column if not exists demo_clock timestamptz;
-- Authority: what HlelaPlan may do on its own (see DEFAULT_SETTINGS in src/lib/shop/types.ts)
alter table shops add column if not exists settings jsonb not null default '{}'::jsonb;

create table if not exists products (
  id uuid primary key,
  shop_id uuid not null references shops(id) on delete cascade,
  slug text not null,
  name text not null,
  short_name text not null,
  sell_cents integer not null check (sell_cents >= 0),
  cost_cents integer not null check (cost_cents >= 0),
  stock integer not null check (stock >= 0),          -- stops overselling, even with two messages at once
  min_stock integer not null default 0 check (min_stock >= 0),
  unique (shop_id, slug),
  unique (shop_id, id)
);

create table if not exists customers (
  id uuid primary key,
  shop_id uuid not null references shops(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  unique (shop_id, id)
);
create unique index if not exists customers_shop_name on customers (shop_id, lower(name));

-- Composite foreign keys (shop_id, id) make sure a row can only point at the same shop's data.
create table if not exists sales (
  id uuid primary key,
  shop_id uuid not null references shops(id) on delete cascade,
  product_id uuid not null,
  qty integer not null check (qty > 0),
  unit_cents integer not null check (unit_cents >= 0),
  unit_cost_cents integer not null check (unit_cost_cents >= 0),
  source text not null check (source in ('cash', 'credit', 'count')),
  customer_id uuid,
  created_at timestamptz not null default now(),
  foreign key (shop_id, product_id) references products (shop_id, id),
  foreign key (shop_id, customer_id) references customers (shop_id, id)
);
create index if not exists sales_shop_time on sales (shop_id, created_at desc);

create table if not exists credit_entries (
  id uuid primary key,
  shop_id uuid not null references shops(id) on delete cascade,
  customer_id uuid not null,
  amount_cents integer not null check (amount_cents <> 0),  -- positive = took goods, negative = paid back
  description text not null default '',
  created_at timestamptz not null default now(),
  foreign key (shop_id, customer_id) references customers (shop_id, id)
);

create table if not exists payments (
  id uuid primary key,
  shop_id uuid not null references shops(id) on delete cascade,
  customer_id uuid not null,
  amount_cents integer not null check (amount_cents > 0),
  created_at timestamptz not null default now(),
  foreign key (shop_id, customer_id) references customers (shop_id, id)
);

create table if not exists reminders (
  id uuid primary key,
  shop_id uuid not null references shops(id) on delete cascade,
  customer_id uuid not null,
  text text not null,
  status text not null check (status in ('draft', 'approved')),
  created_at timestamptz not null default now(),
  foreign key (shop_id, customer_id) references customers (shop_id, id)
);

create table if not exists power_alerts (
  id uuid primary key,
  shop_id uuid not null references shops(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  kind text not null,
  simulated boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists audit_log (
  id uuid primary key,
  shop_id uuid not null references shops(id) on delete cascade,
  tool text not null,
  note text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists audit_shop_time on audit_log (shop_id, created_at desc);

-- What the autopilot noticed, why, and what it did.
create table if not exists agent_events (
  id uuid primary key,
  shop_id uuid not null references shops(id) on delete cascade,
  trigger text not null,
  reasoning text not null,
  actions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists agent_events_shop_time on agent_events (shop_id, created_at desc);

-- The WhatsApp conversation, shown on the phone view and the dashboard.
create table if not exists chat_messages (
  id uuid primary key,
  shop_id uuid not null references shops(id) on delete cascade,
  sender text not null check (sender in ('owner', 'agent')),
  text text not null,
  trace jsonb not null default '[]'::jsonb,
  proactive boolean not null default false,
  created_at timestamptz not null default now(),
  seq bigint generated always as identity
);
create index if not exists chat_messages_shop_seq on chat_messages (shop_id, seq desc);

-- Remembers handled requests so a retried WhatsApp message isn't recorded twice.
create table if not exists processed_requests (
  shop_id uuid not null references shops(id) on delete cascade,
  request_id text not null,
  created_at timestamptz not null default now(),
  primary key (shop_id, request_id)
);

-- Row Level Security on, with no public policies: only the server (service role key) can read or write.
alter table shops enable row level security;
alter table products enable row level security;
alter table customers enable row level security;
alter table sales enable row level security;
alter table credit_entries enable row level security;
alter table payments enable row level security;
alter table reminders enable row level security;
alter table power_alerts enable row level security;
alter table audit_log enable row level security;
alter table processed_requests enable row level security;
alter table agent_events enable row level security;
alter table chat_messages enable row level security;

-- Applies one action's changes in a single transaction: all of it, or none of it.
create or replace function apply_changes(p_shop uuid, p_request text, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  d jsonb;
begin
  if p_request is not null then
    insert into processed_requests (shop_id, request_id) values (p_shop, p_request) on conflict do nothing;
    if not found then
      return jsonb_build_object('duplicate', true);
    end if;
  end if;

  for d in select * from jsonb_array_elements(coalesce(p_changes -> 'stock_deltas', '[]'::jsonb)) loop
    update products set stock = stock + (d ->> 'delta')::int
      where id = (d ->> 'product_id')::uuid and shop_id = p_shop;
    if not found then
      raise exception 'Unknown product %', d ->> 'product_id';
    end if;
  end loop;

  insert into customers (id, shop_id, name)
    select x.id, p_shop, x.name
    from jsonb_to_recordset(coalesce(p_changes -> 'customers', '[]'::jsonb)) as x(id uuid, name text)
    on conflict (id) do nothing;

  insert into sales (id, shop_id, product_id, qty, unit_cents, unit_cost_cents, source, customer_id, created_at)
    select x.id, p_shop, x.product_id, x.qty, x.unit_cents, x.unit_cost_cents, x.source, x.customer_id, x.created_at
    from jsonb_to_recordset(coalesce(p_changes -> 'sales', '[]'::jsonb))
      as x(id uuid, product_id uuid, qty int, unit_cents int, unit_cost_cents int, source text, customer_id uuid, created_at timestamptz);

  insert into credit_entries (id, shop_id, customer_id, amount_cents, description, created_at)
    select x.id, p_shop, x.customer_id, x.amount_cents, x.description, x.created_at
    from jsonb_to_recordset(coalesce(p_changes -> 'credit_entries', '[]'::jsonb))
      as x(id uuid, customer_id uuid, amount_cents int, description text, created_at timestamptz);

  insert into payments (id, shop_id, customer_id, amount_cents, created_at)
    select x.id, p_shop, x.customer_id, x.amount_cents, x.created_at
    from jsonb_to_recordset(coalesce(p_changes -> 'payments', '[]'::jsonb))
      as x(id uuid, customer_id uuid, amount_cents int, created_at timestamptz);

  insert into reminders (id, shop_id, customer_id, text, status, created_at)
    select x.id, p_shop, x.customer_id, x.text, x.status, x.created_at
    from jsonb_to_recordset(coalesce(p_changes -> 'reminders', '[]'::jsonb))
      as x(id uuid, customer_id uuid, text text, status text, created_at timestamptz);

  update reminders r set status = x.status
    from jsonb_to_recordset(coalesce(p_changes -> 'reminder_status', '[]'::jsonb)) as x(id uuid, status text)
    where r.id = x.id and r.shop_id = p_shop;

  insert into power_alerts (id, shop_id, starts_at, ends_at, kind, simulated, created_at)
    select x.id, p_shop, x.starts_at, x.ends_at, x.kind, x.simulated, x.created_at
    from jsonb_to_recordset(coalesce(p_changes -> 'power_alerts', '[]'::jsonb))
      as x(id uuid, starts_at timestamptz, ends_at timestamptz, kind text, simulated boolean, created_at timestamptz);

  insert into agent_events (id, shop_id, trigger, reasoning, actions, created_at)
    select x.id, p_shop, x.trigger, x.reasoning, x.actions, x.created_at
    from jsonb_to_recordset(coalesce(p_changes -> 'agent_events', '[]'::jsonb))
      as x(id uuid, trigger text, reasoning text, actions jsonb, created_at timestamptz);

  insert into audit_log (id, shop_id, tool, note, created_at)
    select x.id, p_shop, x.tool, x.note, x.created_at
    from jsonb_to_recordset(coalesce(p_changes -> 'audit', '[]'::jsonb))
      as x(id uuid, tool text, note text, created_at timestamptz);

  return jsonb_build_object('duplicate', false);
end;
$$;

revoke all on function apply_changes(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function apply_changes(uuid, text, jsonb) to service_role;
