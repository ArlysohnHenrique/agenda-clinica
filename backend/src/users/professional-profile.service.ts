import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateProfessionalProfileDto } from './users.dto';
import { DemoService } from '../demo/demo.service';

export type ImageKind = 'logo' | 'assinatura';

/** Perfil usado no cabeçalho, na assinatura e no rodapé dos documentos impressos. */
export interface ProfessionalProfile {
  id: string;
  name: string;
  docName: string | null;
  specialty: string | null;
  specialties: string[];
  councilType: string | null;
  councilNumber: string | null;
  councilState: string | null;
  rqe: string | null;
  docPhone: string | null;
  docAddress: string | null;
  docCity: string | null;
  bookingPriceCents: number | null;
  whatsappPhone: string | null;
  /** Imagens como data URL, prontas para <img src>. */
  logo: string | null;
  signature: string | null;
}

const MAX_IMAGE_BYTES = 500 * 1024;

/** Só formatos de imagem rasterizada. SVG fica de fora: pode carregar script. */
const SIGNATURES: { mime: string; test: (b: Buffer) => boolean }[] = [
  { mime: 'image/png', test: (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/jpeg', test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/webp', test: (b) => b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' },
];

/** Lê a data URL e confere que o conteúdo é mesmo a imagem declarada. */
export function parseImageDataUrl(dataUrl: string): { mime: string; data: Buffer } {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) throw new BadRequestException('Envie uma imagem PNG, JPG ou WebP');
  const [, mime, base64] = match;
  const data = Buffer.from(base64, 'base64');
  if (data.length === 0) throw new BadRequestException('Imagem vazia');
  if (data.length > MAX_IMAGE_BYTES) throw new BadRequestException('Imagem grande demais (máximo de 500 KB)');
  const detected = SIGNATURES.find((s) => s.test(data));
  if (!detected || detected.mime !== mime) throw new BadRequestException('O arquivo não é uma imagem PNG, JPG ou WebP válida');
  return { mime, data };
}

const profileSelect = {
  id: true,
  name: true,
  docName: true,
  specialty: true,
  specialties: true,
  councilType: true,
  councilNumber: true,
  councilState: true,
  rqe: true,
  docPhone: true,
  docAddress: true,
  docCity: true,
  bookingPriceCents: true,
  whatsappPhone: true,
  logoData: true,
  logoMime: true,
  signatureData: true,
  signatureMime: true,
} satisfies Prisma.UserSelect;

type ProfileRow = Prisma.UserGetPayload<{ select: typeof profileSelect }>;

function toDataUrl(data: Uint8Array | null, mime: string | null): string | null {
  return data && mime ? `data:${mime};base64,${Buffer.from(data).toString('base64')}` : null;
}

function toView(row: ProfileRow): ProfessionalProfile {
  const { logoData, logoMime, signatureData, signatureMime, ...rest } = row;
  return { ...rest, logo: toDataUrl(logoData, logoMime), signature: toDataUrl(signatureData, signatureMime) };
}

@Injectable()
export class ProfessionalProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly demo: DemoService,
  ) {}

  /** Qualquer pessoa da clínica pode ler (o recibo da recepção mostra os dados do profissional). */
  async get(actor: AuthUser, id: string): Promise<ProfessionalProfile> {
    const row = await this.prisma.user.findFirst({ where: { id, clinicId: actor.clinicId }, select: profileSelect });
    if (!row) throw new NotFoundException('Profissional não encontrado');
    return toView(row);
  }

  async update(actor: AuthUser, dto: UpdateProfessionalProfileDto): Promise<ProfessionalProfile> {
    const data = { ...dto, councilType: dto.councilType?.toUpperCase() ?? dto.councilType };
    // Especialidade, valor e WhatsApp aparecem para quem agenda pela página pública: na demo, ficam como estão.
    const publicFields = { specialty: 'a especialidade', bookingPriceCents: 'o valor da consulta', whatsappPhone: 'o WhatsApp' } as const;
    const touched = (Object.keys(publicFields) as (keyof typeof publicFields)[]).filter((k) => dto[k] !== undefined);
    if (touched.length > 0 && (await this.demo.isDemoClinic(actor.clinicId))) {
      const current = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: { specialty: true, bookingPriceCents: true, whatsappPhone: true } });
      const changed = touched.find((k) => (dto[k] ?? null) !== current[k]);
      if (changed) {
        throw new ForbiddenException(`Na conta de demonstração não dá para mudar ${publicFields[changed]} (aparece na página pública).`);
      }
    }
    const row = await this.prisma.user.update({ where: { id: actor.id }, data, select: profileSelect });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'UPDATE_PROFILE', entity: 'User', entityId: actor.id });
    return toView(row);
  }

  async setImage(actor: AuthUser, kind: ImageKind, dataUrl: string): Promise<ProfessionalProfile> {
    const { mime, data: buffer } = parseImageDataUrl(dataUrl);
    const data = new Uint8Array(buffer);
    const fields = kind === 'logo' ? { logoData: data, logoMime: mime } : { signatureData: data, signatureMime: mime };
    const row = await this.prisma.user.update({ where: { id: actor.id }, data: fields, select: profileSelect });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'UPDATE_PROFILE', entity: 'User', entityId: actor.id });
    return toView(row);
  }

  async removeImage(actor: AuthUser, kind: ImageKind): Promise<ProfessionalProfile> {
    const fields = kind === 'logo' ? { logoData: null, logoMime: null } : { signatureData: null, signatureMime: null };
    const row = await this.prisma.user.update({ where: { id: actor.id }, data: fields, select: profileSelect });
    await this.audit.log({ clinicId: actor.clinicId, userId: actor.id, action: 'UPDATE_PROFILE', entity: 'User', entityId: actor.id });
    return toView(row);
  }
}
