import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, SuggestionStatus } from '@prisma/client';
import { AuthUser } from '../common/auth-user';
import { DemoService } from '../demo/demo.service';
import { Actor } from '../platform/platform.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateSuggestionDto, UpdateSuggestionDto } from './suggestions.dto';

/** Aparecem no quadro para todas as clínicas. */
const PUBLIC: SuggestionStatus[] = [SuggestionStatus.OPEN, SuggestionStatus.PLANNED, SuggestionStatus.IN_PROGRESS, SuggestionStatus.DONE];
/** Ainda dá para votar (entregue não). */
const VOTABLE: SuggestionStatus[] = [SuggestionStatus.OPEN, SuggestionStatus.PLANNED, SuggestionStatus.IN_PROGRESS];
/** Sugestões aguardando aprovação por usuário (evita enxurrada). */
const MAX_PENDING = 5;

const STATUS_LABEL: Record<SuggestionStatus, string> = {
  PENDING: 'Aguardando aprovação',
  OPEN: 'Sugestões',
  PLANNED: 'Próximos passos',
  IN_PROGRESS: 'Em desenvolvimento',
  DONE: 'Entregue',
  REJECTED: 'Não aprovada',
  MERGED: 'Juntada',
};

export interface SuggestionCard {
  id: string;
  title: string;
  description: string;
  category: string;
  status: SuggestionStatus;
  eta: string | null;
  reply: string | null;
  votes: number;
  votedByMe: boolean;
  mine: boolean;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  /** Só nas "minhas": título da sugestão com que esta foi juntada. */
  mergedInto?: { id: string; title: string } | null;
}

export interface PlatformSuggestion extends Omit<SuggestionCard, 'votedByMe' | 'mine'> {
  clinic: { id: string; name: string } | null;
  author: { name: string; email: string } | null;
  mergedInto: { id: string; title: string } | null;
}

type Row = Prisma.SuggestionGetPayload<{ include: { _count: { select: { votes: true } }; mergedInto: { select: { id: true; title: true } } } }>;

@Injectable()
export class SuggestionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly demo: DemoService,
  ) {}

  // ------------------------------------------------------------------ clínicas

  /** Quadro público (sem autor nem clínica) e as sugestões do próprio usuário, em qualquer situação. */
  async board(user: AuthUser): Promise<{ board: SuggestionCard[]; mine: SuggestionCard[]; updatedAt: Date | null }> {
    const include = { _count: { select: { votes: true } }, mergedInto: { select: { id: true, title: true } } } as const;
    const [publicRows, mineRows, votes] = await Promise.all([
      this.prisma.suggestion.findMany({ where: { status: { in: PUBLIC } }, include, take: 500 }),
      this.prisma.suggestion.findMany({ where: { authorId: user.id }, include, orderBy: { createdAt: 'desc' }, take: 100 }),
      this.prisma.suggestionVote.findMany({ where: { userId: user.id }, select: { suggestionId: true } }),
    ]);
    const voted = new Set(votes.map((v) => v.suggestionId));
    const card = (row: Row, withMerge: boolean): SuggestionCard => ({
      ...this.base(row),
      votedByMe: voted.has(row.id),
      mine: row.authorId === user.id,
      ...(withMerge && { mergedInto: row.mergedInto }),
    });
    const board = publicRows
      .map((r) => card(r, false))
      .sort((a, b) => b.votes - a.votes || +(b.publishedAt ?? b.createdAt) - +(a.publishedAt ?? a.createdAt));
    const updatedAt = publicRows.reduce<Date | null>((max, r) => (!max || r.updatedAt > max ? r.updatedAt : max), null);
    return { board, mine: mineRows.map((r) => card(r, true)), updatedAt };
  }

  async create(user: AuthUser, dto: CreateSuggestionDto): Promise<SuggestionCard> {
    await this.assertNotDemo(user, 'enviar sugestões');
    const pending = await this.prisma.suggestion.count({ where: { authorId: user.id, status: SuggestionStatus.PENDING } });
    if (pending >= MAX_PENDING) {
      throw new BadRequestException(`Você já tem ${MAX_PENDING} sugestões aguardando aprovação. Aguarde a análise para enviar mais.`);
    }
    const row = await this.prisma.suggestion.create({
      data: { clinicId: user.clinicId, authorId: user.id, title: dto.title, description: dto.description, category: dto.category },
      include: { _count: { select: { votes: true } }, mergedInto: { select: { id: true, title: true } } },
    });
    return { ...this.base(row), votedByMe: false, mine: true, mergedInto: null };
  }

  /** O autor retira a própria sugestão enquanto ela aguarda aprovação. */
  async withdraw(user: AuthUser, id: string): Promise<void> {
    const row = await this.prisma.suggestion.findFirst({ where: { id, authorId: user.id } });
    if (!row) throw new NotFoundException('Sugestão não encontrada');
    if (row.status !== SuggestionStatus.PENDING) throw new BadRequestException('Só dá para retirar uma sugestão que ainda aguarda aprovação');
    await this.prisma.suggestion.delete({ where: { id } });
  }

  async vote(user: AuthUser, id: string, on: boolean): Promise<{ votes: number; votedByMe: boolean }> {
    await this.assertNotDemo(user, 'votar');
    const row = await this.prisma.suggestion.findUnique({ where: { id }, select: { status: true } });
    if (!row || !PUBLIC.includes(row.status)) throw new NotFoundException('Sugestão não encontrada');
    if (on) {
      if (!VOTABLE.includes(row.status)) throw new BadRequestException('Esta sugestão já foi entregue');
      await this.prisma.suggestionVote.createMany({ data: [{ suggestionId: id, userId: user.id }], skipDuplicates: true });
    } else {
      await this.prisma.suggestionVote.deleteMany({ where: { suggestionId: id, userId: user.id } });
    }
    const votes = await this.prisma.suggestionVote.count({ where: { suggestionId: id } });
    return { votes, votedByMe: on };
  }

  // ------------------------------------------------------------------ painel da plataforma

  async list(): Promise<{ items: PlatformSuggestion[]; pending: number }> {
    const rows = await this.prisma.suggestion.findMany({
      include: {
        _count: { select: { votes: true } },
        mergedInto: { select: { id: true, title: true } },
        clinic: { select: { id: true, name: true } },
        author: { select: { name: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });
    const items = rows.map((r) => ({ ...this.base(r), clinic: r.clinic, author: r.author, mergedInto: r.mergedInto }));
    return { items, pending: rows.filter((r) => r.status === SuggestionStatus.PENDING).length };
  }

  async update(actor: Actor, id: string, dto: UpdateSuggestionDto): Promise<void> {
    const row = await this.prisma.suggestion.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Sugestão não encontrada');
    if (row.status === SuggestionStatus.MERGED && dto.status) throw new BadRequestException('Esta sugestão foi juntada com outra');
    const data: Prisma.SuggestionUpdateInput = {};
    if (dto.title !== undefined) data.title = dto.title;
    if (dto.description !== undefined) data.description = dto.description;
    if (dto.category !== undefined) data.category = dto.category;
    if (dto.eta !== undefined) data.eta = dto.eta || null;
    if (dto.reply !== undefined) data.reply = dto.reply || null;
    if (dto.status !== undefined && dto.status !== row.status) {
      data.status = dto.status;
      if (PUBLIC.includes(dto.status) && !row.publishedAt) data.publishedAt = new Date();
    }
    await this.prisma.suggestion.update({ where: { id }, data });

    const changes: string[] = [];
    if (data.status) changes.push(`de ${STATUS_LABEL[row.status]} para ${STATUS_LABEL[dto.status!]}`);
    if (dto.title !== undefined || dto.description !== undefined || dto.category !== undefined) changes.push('texto editado');
    if (dto.eta !== undefined) changes.push(`previsão: ${dto.eta || '(nenhuma)'}`);
    if (dto.reply !== undefined) changes.push(dto.reply ? 'resposta escrita' : 'resposta apagada');
    if (changes.length) await this.log(actor, 'SUGGESTION_UPDATED', row.title, changes.join('; '));
  }

  /** Junta uma sugestão repetida com outra: os votos vão para a de destino (sem contar duas vezes a mesma pessoa). */
  async merge(actor: Actor, id: string, targetId: string): Promise<void> {
    if (id === targetId) throw new BadRequestException('Escolha outra sugestão para juntar');
    const [source, target] = await Promise.all([
      this.prisma.suggestion.findUnique({ where: { id } }),
      this.prisma.suggestion.findUnique({ where: { id: targetId } }),
    ]);
    if (!source || !target) throw new NotFoundException('Sugestão não encontrada');
    if (source.status === SuggestionStatus.MERGED) throw new ConflictException('Esta sugestão já foi juntada');
    if (!PUBLIC.includes(target.status)) throw new BadRequestException('Junte com uma sugestão que já está publicada');
    await this.prisma.$transaction(async (tx) => {
      const votes = await tx.suggestionVote.findMany({ where: { suggestionId: id }, select: { userId: true } });
      if (votes.length) {
        await tx.suggestionVote.createMany({ data: votes.map((v) => ({ suggestionId: targetId, userId: v.userId })), skipDuplicates: true });
      }
      // O autor da repetida também conta como interessado na de destino.
      if (source.authorId) {
        await tx.suggestionVote.createMany({ data: [{ suggestionId: targetId, userId: source.authorId }], skipDuplicates: true });
      }
      await tx.suggestionVote.deleteMany({ where: { suggestionId: id } });
      await tx.suggestion.update({ where: { id }, data: { status: SuggestionStatus.MERGED, mergedIntoId: targetId } });
    });
    await this.log(actor, 'SUGGESTION_MERGED', source.title, `juntada com: ${target.title}`);
  }

  /** Apaga de vez (ex.: texto com dado de paciente). */
  async remove(actor: Actor, id: string): Promise<void> {
    const row = await this.prisma.suggestion.findUnique({ where: { id }, select: { title: true } });
    if (!row) throw new NotFoundException('Sugestão não encontrada');
    await this.prisma.suggestion.delete({ where: { id } });
    await this.log(actor, 'SUGGESTION_DELETED', row.title);
  }

  // ------------------------------------------------------------------ apoio

  private base(row: Row) {
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      category: row.category,
      status: row.status,
      eta: row.eta,
      reply: row.reply,
      votes: row._count.votes,
      publishedAt: row.publishedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  /** A conta de demonstração tem o login divulgado: só olha o quadro. */
  private async assertNotDemo(user: AuthUser, what: string): Promise<void> {
    const me = await this.prisma.user.findUnique({ where: { id: user.id }, select: { email: true } });
    if (me && this.demo.isDemoEmail(me.email)) throw new ForbiddenException(`Na demonstração não é possível ${what}`);
  }

  private async log(actor: Actor, action: string, target?: string, detail?: string): Promise<void> {
    await this.prisma.platformAuditLog.create({
      data: { userId: actor.user.id, email: actor.email, action, target: target?.slice(0, 120), detail: detail?.slice(0, 500), ip: actor.ip?.slice(0, 64) },
    });
  }
}
