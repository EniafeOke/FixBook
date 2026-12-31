import { requireSupabase } from '../lib/supabase';
import type { Shop } from '../types/fixbook';

export interface ShopInput {
  name: string;
  phone: string;
  address: string;
}

async function getOwnerId(): Promise<string> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.auth.getUser();
  if (error) throw new Error(error.message);
  if (!data.user) throw new Error('You must be signed in.');
  return data.user.id;
}

/** Load the signed-in owner's shop profile, or null if it does not exist yet. */
export async function getShop(): Promise<Shop | null> {
  const supabase = requireSupabase();
  const ownerId = await getOwnerId();
  const { data, error } = await supabase
    .from('shops')
    .select('id, name, phone, address, updated_at')
    .eq('id', ownerId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return (data as Shop | null) ?? null;
}

/** Insert or update the signed-in owner's shop profile (id is always auth.uid()). */
export async function upsertShop(input: ShopInput): Promise<Shop> {
  const supabase = requireSupabase();
  const ownerId = await getOwnerId();
  const name = input.name.trim();
  const phone = input.phone.trim();
  const address = input.address.trim();

  if (!name) throw new Error('Shop name is required.');

  const { data, error } = await supabase
    .from('shops')
    .upsert(
      {
        id: ownerId,
        name,
        phone: phone || null,
        address: address || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' },
    )
    .select('id, name, phone, address, updated_at')
    .single();

  if (error) throw new Error(error.message);
  return data as Shop;
}
