import { createClient } from './supabase/client';
import { canCoach, type Item } from './coaching';
import type { ScrimAccess } from './scrimDatabase';

const prefix = 'chalize:coaching:v1:';
const conflict = 'Versi baru sudah tersimpan. Salin catatanmu, lalu muat ulang sebelum mengedit lagi.';
type RecordRow = { item_id: string; revision: number; payload: Omit<Item, 'revision'> };
function unpack(row: RecordRow): Item {
  if (
    !row.payload ||
    row.payload.id !== row.item_id ||
    !['brief', 'plan', 'review'].includes(row.payload.kind)
  )
    throw Error('Ada catatan yang tidak bisa dibaca. Muat ulang atau periksa penyimpanan.');
  return { ...row.payload, revision: row.revision } as Item;
}

function store(access: ScrimAccess) {
  if (!canCoach(access)) throw Error('Akses staf diperlukan.');
  const client = createClient();
  if (!client || !access.workspaceId) throw Error('Koneksi workspace tidak tersedia.');
  return client.from('coaching_items');
}

export async function loadCoaching(access: ScrimAccess): Promise<Item[]> {
  if (!canCoach(access)) throw Error('Akses staf diperlukan.');
  if (access.mode === 'local')
    return Object.keys(localStorage)
      .filter((k) => k.startsWith(prefix))
      .map((k) => unpack(JSON.parse(localStorage.getItem(k)!)));
  const all: Item[] = [];
  for (;;) {
    const { data, error } = await store(access)
      .select('item_id,revision,payload')
      .eq('workspace_id', access.workspaceId)
      .order('item_id')
      .range(all.length, all.length + 249);
    if (error) throw Error('Catatan staf belum bisa dimuat. Periksa koneksi dan coba lagi.');
    all.push(...data.map(unpack));
    if (data.length < 250) return all;
  }
}

export async function saveCoaching(access: ScrimAccess, item: Item) {
  if (!canCoach(access)) throw Error('Akses staf diperlukan.');
  const { revision, ...values } = item;
  const payload = { ...values, updatedAt: new Date().toISOString() };
  const record = { item_id: item.id, revision: revision + 1, payload };
  if (access.mode === 'local') {
    const key = prefix + item.id;
    const raw = localStorage.getItem(key);
    if ((raw ? JSON.parse(raw).revision : 0) !== revision) throw Error(conflict);
    localStorage.setItem(key, JSON.stringify(record));
    return unpack(record);
  }
  // Optimistic concurrency per item, never overwrite an unseen revision.
  const table = store(access);
  const query =
    revision === 0
      ? table.insert({ ...record, workspace_id: access.workspaceId })
      : table
          .update({ revision: revision + 1, payload })
          .eq('workspace_id', access.workspaceId)
          .eq('item_id', item.id)
          .eq('revision', revision);
  const { data, error } = await query.select('item_id,revision,payload').maybeSingle();
  if (error && error.code !== '23505')
    throw Error('Gagal menyimpan. Periksa koneksi dan akses staf, lalu coba lagi.');
  if (error || !data) throw Error(conflict);
  return unpack(data);
}
