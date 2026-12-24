/** Builds v1.0.14 – v1.0.20 kept the password here in readable form. */
const LEGACY_CREDS_KEY = 'gia_nvl_saved_creds_v1';
const SAVED_ID_KEY = 'gia_nvl_saved_login_id_v1';

/** Deletes the password left by older builds and keeps only the login ID. Runs on every start. */
export function purgeSavedPassword(storage: Storage = localStorage): void {
  try {
    const legacy = storage.getItem(LEGACY_CREDS_KEY);
    if (legacy === null) return;
    storage.removeItem(LEGACY_CREDS_KEY);
    const bytes = Uint8Array.from(atob(legacy), (c) => c.charCodeAt(0));
    const id = JSON.parse(new TextDecoder().decode(bytes))?.id;
    if (typeof id === 'string' && id && !storage.getItem(SAVED_ID_KEY)) storage.setItem(SAVED_ID_KEY, id);
  } catch {
    // Unreadable data was already removed above
  }
}

export function loadSavedLoginId(): string {
  try {
    return localStorage.getItem(SAVED_ID_KEY) ?? '';
  } catch {
    return '';
  }
}

/** Pass an empty string to forget the ID. */
export function saveLoginId(id: string): void {
  try {
    if (id) localStorage.setItem(SAVED_ID_KEY, id);
    else localStorage.removeItem(SAVED_ID_KEY);
  } catch {
    // Remembering the ID is only a convenience
  }
}
