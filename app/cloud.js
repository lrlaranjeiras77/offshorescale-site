import { CONFIG } from './config.js';

// Acesso ao iCloud privado do usuário (os mesmos dados que o app do iPhone sincroniza).
let container = null;
let syncToken = null;
const profiles = new Map(); // recordName -> { name, modifiedAt, json }

function loadScript(src) {
  return new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = src; s.async = true; s.onload = ok; s.onerror = () => fail(new Error('Não foi possível carregar o CloudKit JS.'));
    document.head.appendChild(s);
  });
}

export function cloudConfigured() { return !!CONFIG.apiToken; }

/// Prepara o login. Chama onSignedIn quando o usuário entrar e onSignedOut quando sair.
export async function setUpCloud({ onSignedIn, onSignedOut }) {
  if (!window.CloudKit) await loadScript('https://cdn.apple-cloudkit.com/ck/2/cloudkit.js');
  window.CloudKit.configure({
    locale: 'pt-br',
    containers: [{
      containerIdentifier: CONFIG.containerIdentifier,
      apiTokenAuth: {
        apiToken: CONFIG.apiToken,
        persist: true,
        signInButton: { id: 'apple-sign-in-button', theme: 'black' },
        signOutButton: { id: 'apple-sign-out-button', theme: 'white' },
      },
      environment: CONFIG.environment,
    }],
  });
  container = window.CloudKit.getDefaultContainer();
  const waitIn = () => container.whenUserSignsIn().then(() => { onSignedIn(); waitOut(); }).catch(() => {});
  const waitOut = () => container.whenUserSignsOut().then(() => { syncToken = null; profiles.clear(); onSignedOut(); waitIn(); }).catch(() => {});
  const user = await container.setUpAuth();
  if (user) { onSignedIn(); waitOut(); } else { onSignedOut(); waitIn(); }
}

/// Busca só o que mudou desde a última vez (token de sincronização da zona). Devolve true se algo mudou.
export async function pullChanges() {
  const db = container.privateCloudDatabase;
  let changed = false, more = true;
  while (more) {
    const resp = await db.fetchRecordZoneChanges({ zoneID: { zoneName: CONFIG.zoneName }, syncToken: syncToken ?? undefined });
    if (resp.hasErrors) {
      const e = resp.errors[0];
      if (e.ckErrorCode === 'ZONE_NOT_FOUND') return changed; // ainda não há dados no iCloud
      throw new Error(e.reason || e.ckErrorCode || 'Erro do iCloud');
    }
    const zone = resp.zones[0];
    for (const r of zone.records) {
      if (r.deleted) { changed = profiles.delete(r.recordName) || changed; continue; }
      if (r.recordType !== CONFIG.recordType) continue;
      const url = r.fields?.payload?.value?.downloadURL;
      if (!url) continue;
      const res = await fetch(url.replace('${f}', 'perfil.json'));
      if (!res.ok) throw new Error('Não foi possível baixar os dados do iCloud.');
      const json = await res.text();
      let name = 'Perfil';
      try { name = JSON.parse(json)?.settings?.name || name; } catch {}
      profiles.set(r.recordName, { name, modifiedAt: r.fields?.modifiedAt?.value ?? 0, json });
      changed = true;
    }
    syncToken = zone.syncToken;
    more = zone.moreComing;
  }
  return changed;
}

export function cloudProfiles() {
  return [...profiles.entries()].map(([id, p]) => ({ id, ...p })).sort((a, b) => b.modifiedAt - a.modifiedAt);
}
