import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FileText, ImagePlus, Trash2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Field';
import { Card } from '@/components/ui/misc';
import { Spinner } from '@/components/ui/Spinner';
import { api, ApiError } from '@/lib/api';
import { parseSpecialties, specialtiesError } from '@/lib/format';
import { queryKeys, useProfessionalProfile } from '@/lib/queries';
import type { ProfessionalProfile } from '@/types';
import { DocumentFooter, DocumentHeader, DocumentSignature, DocumentWatermark } from './DocumentLetterhead';
import { resizeImage } from './image';

const COUNCILS = ['CRM', 'CRP', 'CRO', 'CREFITO', 'CRN', 'CRFa', 'COREN', 'CRF', 'CREF', 'CRBM'];
const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];

type FormData = Record<'docName' | 'specialty' | 'specialties' | 'councilType' | 'councilNumber' | 'councilState' | 'rqe' | 'docPhone' | 'docAddress' | 'docCity', string>;

function toForm(p: ProfessionalProfile): FormData {
  return {
    docName: p.docName ?? '',
    specialty: p.specialty ?? '',
    specialties: p.specialties.join(', '),
    councilType: p.councilType ?? '',
    councilNumber: p.councilNumber ?? '',
    councilState: p.councilState ?? '',
    rqe: p.rqe ?? '',
    docPhone: p.docPhone ?? '',
    docAddress: p.docAddress ?? '',
    docCity: p.docCity ?? '',
  };
}

/** "Minha conta": dados que saem no cabeçalho, na assinatura e no rodapé dos documentos. */
export function ProfessionalProfileCard({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const { data: profile, isLoading } = useProfessionalProfile(userId);
  const { register, handleSubmit, reset, watch, formState } = useForm<FormData>();

  useEffect(() => {
    if (profile) reset(toForm(profile));
  }, [profile, reset]);

  const setProfile = (updated: ProfessionalProfile) => {
    queryClient.setQueryData(queryKeys.profile(userId), updated);
    // A especialidade também aparece na equipe e no "me".
    void queryClient.invalidateQueries({ queryKey: queryKeys.team });
  };

  const save = useMutation({
    mutationFn: (data: FormData) => api.patch<ProfessionalProfile>('/users/me/profile', { ...data, specialties: parseSpecialties(data.specialties) }),
    onSuccess: (updated) => {
      setProfile(updated);
      toast.success('Dados profissionais salvos');
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível salvar'),
  });

  if (isLoading || !profile) {
    return (
      <Card className="grid place-items-center p-10">
        <Spinner className="size-5 text-brand-600" />
      </Card>
    );
  }

  // Pré-visualização com o que está digitado, antes de salvar.
  const values = watch();
  const preview: ProfessionalProfile = {
    ...profile,
    ...Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v?.trim() ? v.trim() : null])),
    specialties: parseSpecialties(values.specialties ?? ''),
  };

  return (
    <Card className="p-6">
      <h2 className="flex items-center gap-2 font-semibold text-slate-900">
        <FileText className="size-4 text-brand-600" /> Dados profissionais (documentos)
      </h2>
      <p className="mt-1 text-sm text-slate-500">Aparecem no receituário, atestado, declaração, laudo e recibo.</p>

      <div className="mt-6 grid gap-8 xl:grid-cols-2">
        <form onSubmit={handleSubmit((data) => save.mutate(data))} className="space-y-4" noValidate>
          <Input label="Nome nos documentos" placeholder="Ex.: Dra. Maria Silva" hint={`Em branco, usa "${profile.name}"`} maxLength={120} {...register('docName')} />
          <Input label="Profissão / especialidade principal" placeholder="Ex.: Psicóloga clínica" maxLength={120} {...register('specialty')} />
          <Input
            label="Especialidades e áreas de atuação"
            placeholder="Ex.: TCC, Ansiedade, Terapia de casal"
            hint="Separe por vírgula (até 10). Aparecem no cabeçalho dos documentos."
            error={formState.errors.specialties?.message}
            {...register('specialties', { validate: (v) => specialtiesError(v) ?? true })}
          />
          <div className="grid gap-4 sm:grid-cols-[1fr_1.4fr_0.8fr]">
            <Input label="Conselho" placeholder="CRM, CRP..." list="councils" maxLength={20} {...register('councilType')} />
            <Input label="Número do registro" placeholder="Ex.: 06/123456" maxLength={30} {...register('councilNumber')} />
            <Select label="UF" {...register('councilState')}>
              <option value="">—</option>
              {UFS.map((uf) => (
                <option key={uf}>{uf}</option>
              ))}
            </Select>
          </div>
          <datalist id="councils">
            {COUNCILS.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <Input label="RQE (opcional)" hint="Registro de Qualificação de Especialista (médicos)" maxLength={30} {...register('rqe')} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Telefone do consultório" placeholder="(11) 99999-0000" maxLength={20} {...register('docPhone')} />
            <Input label="Cidade" placeholder="Ex.: São Paulo" hint="Sai na data: “São Paulo, 3 de dezembro de 2026”" maxLength={80} {...register('docCity')} />
          </div>
          <Input label="Endereço do consultório" placeholder="Rua, número, sala, bairro" maxLength={255} {...register('docAddress')} />

          <div className="grid gap-4 sm:grid-cols-2">
            <ImageField kind="logo" label="Logo" hint="PNG com fundo transparente fica melhor" current={profile.logo} onChange={setProfile} />
            <ImageField kind="assinatura" label="Assinatura digitalizada (opcional)" hint="Foto da assinatura em papel branco, recortada" current={profile.signature} onChange={setProfile} />
          </div>

          <Button type="submit" loading={save.isPending} disabled={!formState.isDirty}>
            Salvar dados profissionais
          </Button>
        </form>

        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">Pré-visualização</p>
          <div className="relative isolate space-y-6 overflow-hidden rounded-xl border border-slate-200 bg-white p-6">
            <DocumentWatermark profile={preview} />
            <div className="border-b border-slate-200 pb-4">
              <DocumentHeader profile={preview} />
            </div>
            <div className="space-y-2" aria-hidden>
              <div className="h-2 w-11/12 rounded bg-slate-100" />
              <div className="h-2 w-10/12 rounded bg-slate-100" />
              <div className="h-2 w-8/12 rounded bg-slate-100" />
            </div>
            <DocumentSignature profile={preview} />
            <DocumentFooter profile={preview} />
          </div>
        </div>
      </div>
    </Card>
  );
}

function ImageField({
  kind,
  label,
  hint,
  current,
  onChange,
}: {
  kind: 'logo' | 'assinatura';
  label: string;
  hint: string;
  current: string | null;
  onChange: (profile: ProfessionalProfile) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const dataUrl = kind === 'logo' ? await resizeImage(file, 600, 300) : await resizeImage(file, 700, 250);
      return api.put<ProfessionalProfile>(`/users/me/images/${kind}`, { dataUrl });
    },
    onSuccess: (updated) => {
      onChange(updated);
      toast.success(kind === 'logo' ? 'Logo atualizado' : 'Assinatura atualizada');
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Não foi possível enviar a imagem'),
  });
  const remove = useMutation({
    mutationFn: () => api.delete<ProfessionalProfile>(`/users/me/images/${kind}`),
    onSuccess: onChange,
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'Não foi possível remover'),
  });

  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-slate-700">{label}</p>
      <div className="grid h-24 place-items-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-2">
        {current ? <img src={current} alt={label} className="max-h-20 max-w-full object-contain" /> : <span className="text-xs text-slate-400">Nenhuma imagem</span>}
      </div>
      <div className="flex gap-2">
        <Button type="button" variant="secondary" size="sm" loading={upload.isPending} onClick={() => inputRef.current?.click()}>
          <ImagePlus className="size-4" /> {current ? 'Trocar' : 'Enviar'}
        </Button>
        {current && (
          <Button type="button" variant="secondary" size="sm" loading={remove.isPending} onClick={() => remove.mutate()} aria-label={`Remover ${label}`}>
            <Trash2 className="size-4" />
          </Button>
        )}
      </div>
      <p className="text-xs text-slate-500">{hint}</p>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) upload.mutate(file);
        }}
      />
    </div>
  );
}
