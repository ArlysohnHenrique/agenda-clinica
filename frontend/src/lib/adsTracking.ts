/**
 * Medição dos anúncios do Google (Google Tag Manager), só nas páginas públicas e só com a permissão da pessoa.
 * Dentro do sistema (agenda, pacientes, prontuário) e nas páginas do paciente o Google nunca é carregado:
 * ao sair das páginas públicas com ele carregado, a página é recarregada para tirá-lo da memória.
 * O servidor libera os endereços do Google só nessas páginas (ver app.setup.ts).
 */

const GTM_ID = 'GTM-W96GS8FZ';
const CONSENT_KEY = 'senspsi-cookies';

/** Páginas onde o Google pode rodar (apresentação, cadastro, login e textos legais). */
export const TRACKED_PATHS = new Set(['/conheca', '/cadastro', '/login', '/privacidade', '/termos']);

export type Consent = 'accepted' | 'rejected';

type DataLayerWindow = Window & { dataLayer?: unknown[] };

let loaded = false;

export function getConsent(): Consent | null {
  try {
    const value = localStorage.getItem(CONSENT_KEY);
    return value === 'accepted' || value === 'rejected' ? value : null;
  } catch {
    return null;
  }
}

export function setConsent(value: Consent | null): void {
  try {
    if (value) localStorage.setItem(CONSENT_KEY, value);
    else localStorage.removeItem(CONSENT_KEY);
  } catch {
    // Navegador sem armazenamento (modo privado antigo): vale só nesta visita.
  }
}

export function isTrackedPath(path: string): boolean {
  return TRACKED_PATHS.has(path);
}

export function isAdsLoaded(): boolean {
  return loaded;
}

/** Carrega o Google Tag Manager (uma vez), se a pessoa aceitou e a página é pública. */
export function loadAds(path: string): void {
  if (loaded || getConsent() !== 'accepted' || !isTrackedPath(path)) return;
  loaded = true;
  const w = window as DataLayerWindow;
  w.dataLayer = w.dataLayer || [];
  w.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`;
  document.head.appendChild(script);
}

/**
 * Conta de clínica criada (conversão dos anúncios): evento "sign_up" para o Tag Manager.
 * Espera o Google confirmar o envio (no máximo 2 s) antes de seguir para o sistema, que recarrega a página.
 */
export function trackSignUp(): Promise<void> {
  if (!loaded) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    (window as DataLayerWindow).dataLayer?.push({ event: 'sign_up', eventCallback: finish, eventTimeout: 2000 });
    setTimeout(finish, 2100);
  });
}
