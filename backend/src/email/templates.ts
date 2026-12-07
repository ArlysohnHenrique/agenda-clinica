import type { EmailMessage } from './email.service';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function layout(title: string, paragraphs: string[], button?: { label: string; url: string }): string {
  const body = paragraphs.map((p) => `<p style="margin:0 0 16px;line-height:1.5">${p}</p>`).join('');
  const cta = button
    ? `<p style="margin:24px 0"><a href="${escapeHtml(button.url)}" style="background:#124d55;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600">${escapeHtml(button.label)}</a></p>`
    : '';
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f8fafc;font-family:Arial,sans-serif;color:#0f172a">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;padding:32px">
<p style="margin:0 0 20px;font-size:20px;font-weight:800;letter-spacing:-0.3px"><span style="color:#124d55">Sens</span><span style="color:#23262b">Psi</span></p>
<h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(title)}</h1>${body}${cta}
<p style="margin:24px 0 0;font-size:12px;color:#64748b">SensPsi · Gestão de consultórios de psicologia. Se você não pediu este e-mail, pode ignorá-lo.</p>
</div></body></html>`;
}

/** Link para confirmar o cadastro (vale 24 horas). */
export function verifyEmailMessage(to: string, name: string, url: string): EmailMessage {
  return {
    to,
    subject: 'Confirme seu e-mail para ativar sua clínica',
    text: `Olá, ${name}!\n\nPara ativar sua conta no SensPsi, abra o link abaixo (vale 24 horas):\n\n${url}\n\nSe você não criou uma conta, ignore este e-mail.`,
    html: layout(
      'Confirme seu e-mail',
      [`Olá, ${escapeHtml(name)}!`, 'Para ativar sua conta no SensPsi, clique no botão abaixo. O link vale 24 horas.'],
      { label: 'Confirmar e-mail', url },
    ),
  };
}

/** Alguém tentou cadastrar um e-mail que já tem conta: avisa o dono, sem revelar isso na tela. */
export function accountExistsMessage(to: string, loginUrl: string): EmailMessage {
  return {
    to,
    subject: 'Você já tem uma conta no SensPsi',
    text: `Alguém tentou criar uma conta no SensPsi com este e-mail, mas ele já está cadastrado.\n\nSe foi você, entre pelo link: ${loginUrl}\n\nSe não foi você, ignore este e-mail. Nenhuma conta nova foi criada.`,
    html: layout(
      'Você já tem uma conta',
      ['Alguém tentou criar uma conta no SensPsi com este e-mail, mas ele já está cadastrado.', 'Se não foi você, ignore este e-mail. Nenhuma conta nova foi criada.'],
      { label: 'Entrar na minha conta', url: loginUrl },
    ),
  };
}

/** Link para criar uma senha nova (vale 1 hora, uso único). */
export function resetPasswordMessage(to: string, name: string, url: string): EmailMessage {
  return {
    to,
    subject: 'Redefinir sua senha',
    text: `Olá, ${name}!\n\nRecebemos um pedido para redefinir a senha da sua conta no SensPsi. Para criar uma senha nova, abra o link abaixo (vale 1 hora e só pode ser usado uma vez):\n\n${url}\n\nSe você não pediu, ignore este e-mail: sua senha continua a mesma.`,
    html: layout(
      'Redefinir sua senha',
      [
        `Olá, ${escapeHtml(name)}!`,
        'Recebemos um pedido para redefinir a senha da sua conta no SensPsi. O link abaixo vale 1 hora e só pode ser usado uma vez.',
        'Se você não pediu, ignore este e-mail: sua senha continua a mesma.',
      ],
      { label: 'Criar senha nova', url },
    ),
  };
}

/** Aviso depois que a senha foi trocada pelo link (se não foi o dono, ele fica sabendo). */
export function passwordChangedMessage(to: string, name: string, forgotUrl: string): EmailMessage {
  return {
    to,
    subject: 'Sua senha foi alterada',
    text: `Olá, ${name}!\n\nA senha da sua conta no SensPsi acabou de ser alterada e todas as sessões abertas foram encerradas.\n\nSe não foi você, peça uma senha nova agora: ${forgotUrl}`,
    html: layout(
      'Sua senha foi alterada',
      [
        `Olá, ${escapeHtml(name)}!`,
        'A senha da sua conta no SensPsi acabou de ser alterada e todas as sessões abertas foram encerradas.',
        'Se não foi você, peça uma senha nova agora mesmo.',
      ],
      { label: 'Pedir senha nova', url: forgotUrl },
    ),
  };
}

/** Aviso aos administradores da plataforma: alguém viu a chave do prontuário ou baixou um backup. */
export function platformSecurityAlertMessage(to: string, what: string, who: string, ip: string | undefined, when: Date): EmailMessage {
  const date = when.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
  const lines = [`${what}.`, `Quem: ${who}`, `Quando: ${date} (horário de Brasília)`, `IP: ${ip ?? 'desconhecido'}`];
  return {
    to,
    subject: `Aviso de segurança: ${what.toLowerCase()}`,
    text: `${lines.join('\n')}\n\nSe não foi alguém da equipe, bloqueie o acesso ao painel e troque a senha dessa conta agora.`,
    html: layout('Aviso de segurança do painel', [
      ...lines.map(escapeHtml),
      'Se não foi alguém da equipe, bloqueie o acesso ao painel e troque a senha dessa conta agora.',
    ]),
  };
}

/** O backup diário automático não foi enviado ao Google Drive. */
export function backupFailedMessage(to: string, reason: string, when: Date): EmailMessage {
  const date = when.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
  return {
    to,
    subject: 'O backup diário do SensPsi falhou',
    text: `O backup automático de ${date} não foi enviado ao Google Drive.\n\nMotivo: ${reason}\n\nAbra o painel da plataforma → Backups e chave para conferir e tentar de novo.`,
    html: layout('O backup diário falhou', [
      `O backup automático de ${escapeHtml(date)} não foi enviado ao Google Drive.`,
      `Motivo: ${escapeHtml(reason)}`,
      'Abra o painel da plataforma → Backups e chave para conferir e tentar de novo.',
    ]),
  };
}

/** Aviso aos administradores da plataforma: o Mercado Pago devolveu (ou o cliente contestou) uma assinatura. */
export function subscriptionRefundMessage(to: string, title: string, lines: string[]): EmailMessage {
  return {
    to,
    subject: `SensPsi: ${title.toLowerCase()}`,
    text: `${lines.join('\n')}\n\nDetalhes no painel da plataforma → Auditoria.`,
    html: layout(title, [...lines.map(escapeHtml), 'Detalhes no painel da plataforma → Auditoria.']),
  };
}
