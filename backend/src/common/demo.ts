import { ForbiddenException } from '@nestjs/common';

/** Conta de demonstração pública (login divulgado no README)? */
export function isDemoEmail(demoEmails: string[], email: string): boolean {
  return demoEmails.includes(email.toLowerCase());
}

/** Bloqueia ações que deixariam a demo inutilizável ou ligariam dados pessoais de um visitante a ela. */
export function assertNotDemo(demoEmails: string[], email: string, action: string): void {
  if (isDemoEmail(demoEmails, email)) {
    throw new ForbiddenException(`Na conta de demonstração não é possível ${action}.`);
  }
}
