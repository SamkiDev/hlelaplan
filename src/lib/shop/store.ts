import { MemoryStore } from "./memory-store";
import { SupabaseStore } from "./supabase-store";
import type { ShopStore } from "./types";

/**
 * Picks the store: Supabase when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set,
 * otherwise in-memory demo data. Kept on globalThis so dev hot-reloads keep the data.
 */
const g = globalThis as unknown as { __hlelaplanStore?: ShopStore };

export function getStore(): ShopStore {
  if (!g.__hlelaplanStore) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    g.__hlelaplanStore = url && key ? new SupabaseStore(url, key) : new MemoryStore();
  }
  return g.__hlelaplanStore;
}
