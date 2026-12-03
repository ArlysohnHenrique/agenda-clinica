import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';

/**
 * Converte erros conhecidos do banco em respostas HTTP claras,
 * sem vazar detalhes internos (nomes de tabelas, SQL) para o cliente.
 */
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(PrismaExceptionFilter.name);

  catch(error: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();

    switch (error.code) {
      case 'P2002':
        res.status(HttpStatus.CONFLICT).json({ statusCode: 409, message: 'Registro duplicado' });
        return;
      case 'P2025':
        res.status(HttpStatus.NOT_FOUND).json({ statusCode: 404, message: 'Registro não encontrado' });
        return;
      case 'P2003':
        res.status(HttpStatus.CONFLICT).json({ statusCode: 409, message: 'Registro em uso por outros dados' });
        return;
      default:
        this.logger.error(`Erro de banco ${error.code}`, error.stack);
        res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ statusCode: 500, message: 'Erro interno' });
    }
  }
}
