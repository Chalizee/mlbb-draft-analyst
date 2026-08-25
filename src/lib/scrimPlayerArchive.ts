import { createClient as createSupabaseClient } from '@/lib/supabase/client';
import type { ScrimAccess } from '@/lib/scrimDatabase';

const LOCAL_ARCHIVE_KEY = 'chalize:scrim-player-archives:v1';

export async function listArchivedScrimPlayerKeys(
  access?: ScrimAccess | null,
) {
  if (!access || access.mode === 'local') {
    return readLocalArchive();
  }

  if (access.mode !== 'cloud' || !access.workspaceId) return [];

  const supabase = createSupabaseClient();
  if (!supabase) return readLocalArchive();

  const { data, error } = await supabase
    .from('scrim_player_archives')
    .select('player_key')
    .eq('workspace_id', access.workspaceId)
    .order('archived_at', { ascending: false });

  if (error) throw new Error(archiveErrorMessage(error.message));
  return (data ?? [])
    .map((row) => (typeof row.player_key === 'string' ? row.player_key : ''))
    .filter(Boolean);
}

export async function setScrimPlayerArchived({
  access,
  playerKey,
  displayName,
  role,
  archived,
}: {
  access?: ScrimAccess | null;
  playerKey: string;
  displayName: string;
  role: string;
  archived: boolean;
}) {
  if (!access || access.mode === 'local') {
    updateLocalArchive(playerKey, archived);
    return 'local' as const;
  }

  if (access.mode !== 'cloud' || !access.workspaceId || !access.canEdit) {
    throw new Error('This workspace is read only.');
  }

  const supabase = createSupabaseClient();
  if (!supabase) {
    updateLocalArchive(playerKey, archived);
    return 'local' as const;
  }

  if (archived) {
    const { error } = await supabase.from('scrim_player_archives').upsert(
      {
        workspace_id: access.workspaceId,
        player_key: playerKey,
        display_name: displayName,
        role_snapshot: role,
        archived_at: new Date().toISOString(),
      },
      { onConflict: 'workspace_id,player_key' },
    );

    if (error) throw new Error(archiveErrorMessage(error.message));
  } else {
    const { error } = await supabase
      .from('scrim_player_archives')
      .delete()
      .eq('workspace_id', access.workspaceId)
      .eq('player_key', playerKey);

    if (error) throw new Error(archiveErrorMessage(error.message));
  }

  return 'cloud' as const;
}

function readLocalArchive() {
  if (typeof window === 'undefined') return [];

  try {
    const value = JSON.parse(window.localStorage.getItem(LOCAL_ARCHIVE_KEY) ?? '[]');
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

function updateLocalArchive(playerKey: string, archived: boolean) {
  if (typeof window === 'undefined') return;

  const keys = new Set(readLocalArchive());
  if (archived) keys.add(playerKey);
  else keys.delete(playerKey);
  window.localStorage.setItem(LOCAL_ARCHIVE_KEY, JSON.stringify([...keys]));
}

function archiveErrorMessage(message: string) {
  if (
    message.includes('scrim_player_archives') ||
    message.toLowerCase().includes('schema cache')
  ) {
    return 'Player archive database is not ready. Run supabase/player-archive.sql once.';
  }
  return message;
}
