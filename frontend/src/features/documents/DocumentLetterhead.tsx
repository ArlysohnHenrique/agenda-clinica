import type { ProfessionalProfile } from '@/types';

/** "CRP 06/123456" ou "CRM 123456/SP". */
export function councilLabel(profile: Pick<ProfessionalProfile, 'councilType' | 'councilNumber' | 'councilState'>): string | null {
  if (!profile.councilType || !profile.councilNumber) return null;
  // Números com região embutida (CRP 06/123456) já identificam o conselho regional.
  const withState = profile.councilState && !profile.councilNumber.includes('/');
  return `${profile.councilType} ${profile.councilNumber}${withState ? `/${profile.councilState}` : ''}`;
}

export function displayName(profile: Pick<ProfessionalProfile, 'docName' | 'name'>): string {
  return profile.docName ?? profile.name;
}

/** Cabeçalho dos documentos: logo, nome, especialidade e registro no conselho. */
export function DocumentHeader({ profile, fallbackTitle }: { profile: ProfessionalProfile | undefined; fallbackTitle?: string }) {
  if (!profile) return fallbackTitle ? <h1 className="text-xl font-semibold text-slate-900">{fallbackTitle}</h1> : null;
  const council = councilLabel(profile);
  const lines = [
    profile.specialty,
    profile.specialties?.length ? profile.specialties.join(' · ') : null,
    [council, profile.rqe && `RQE ${profile.rqe}`].filter(Boolean).join(' · '),
  ].filter(Boolean);
  return (
    <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-5">
      {profile.logo && <img src={profile.logo} alt="" className="max-h-20 max-w-40 object-contain" />}
      <div className="min-w-0">
        <p className="text-lg font-semibold text-slate-900">{displayName(profile)}</p>
        {lines.map((line) => (
          <p key={line} className="text-sm text-slate-600">
            {line}
          </p>
        ))}
      </div>
    </div>
  );
}

/**
 * Marca d'água com a logo do profissional: grande, no meio da folha, com 20% de opacidade e atrás do texto.
 * A folha (o pai) precisa de `relative isolate`. Na impressão fica `fixed`, então se repete em todas as páginas.
 */
export function DocumentWatermark({ profile }: { profile: ProfessionalProfile | undefined }) {
  if (!profile?.logo) return null;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 flex items-center justify-center print:fixed">
      <img src={profile.logo} alt="" className="max-h-[60%] w-[70%] object-contain opacity-20" />
    </div>
  );
}

/** Assinatura: imagem (se houver) sobre a linha, com nome e registro. */
export function DocumentSignature({ profile }: { profile: ProfessionalProfile | undefined }) {
  if (!profile) return null;
  const council = councilLabel(profile);
  return (
    <div className="mx-auto w-full max-w-72 text-center text-sm text-slate-700">
      <div className="flex h-20 items-end justify-center">
        {profile.signature && <img src={profile.signature} alt="" className="max-h-20 max-w-full object-contain" />}
      </div>
      <div className="border-t border-slate-500 pt-2">
        <p className="font-medium text-slate-900">{displayName(profile)}</p>
        {council && <p>{council}</p>}
      </div>
    </div>
  );
}

/** Rodapé com endereço e telefone do consultório. */
export function DocumentFooter({ profile }: { profile: ProfessionalProfile | undefined }) {
  const parts = [profile?.docAddress, profile?.docPhone].filter(Boolean);
  if (parts.length === 0) return null;
  // Cada parte inteira numa linha (o telefone não quebra no meio).
  return (
    <p className="border-t border-slate-200 pt-3 text-center text-xs text-slate-500">
      {parts.map((part, i) => (
        <span key={part}>
          {i > 0 && ' · '}
          <span className="whitespace-nowrap">{part}</span>
        </span>
      ))}
    </p>
  );
}
