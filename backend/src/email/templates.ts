import type { EmailMessage } from './email.service';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function layout(title: string, paragraphs: string[], button?: { label: string; url: string }): string {
  const body = paragraphs.map((p) => `<p style="margin:0 0 16px;line-height:1.5">${p}</p>`).join('');
  const cta = button
    ? `<p style="margin:24px 0"><a href="${escapeHtml(button.url)}" style="background:#4f46e5;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600">${escapeHtml(button.label)}</a></p>`
    : '';
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f8fafc;font-family:Arial,sans-serif;color:#0f172a">
<div style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;padding:32px">
<h1 style="font-size:20px;margin:0 0 16px">${escapeHtml(title)}</h1>${body}${cta}
<p style="margin:24px 0 0;font-size:12px;color:#64748b">Agenda Clínica. Se você não pediu este e-mail, pode ignorá-lo.</p>
</div></body></html>`;
}

/** Link para confirmar o cadastro (vale 24 horas). */
export function verifyEmailMessage(to: string, name: string, url: string): EmailMessage {
  return {
    to,
    subject: 'Confirme seu e-mail para ativar sua clínica',
    text: `Olá, ${name}!\n\nPara ativar sua conta na Agenda Clínica, abra o link abaixo (vale 24 horas):\n\n${url}\n\nSe você não criou uma conta, ignore este e-mail.`,
    html: layout(
      'Confirme seu e-mail',
      [`Olá, ${escapeHtml(name)}!`, 'Para ativar sua conta na Agenda Clínica, clique no botão abaixo. O link vale 24 horas.'],
      { label: 'Confirmar e-mail', url },
    ),
  };
}

/** Alguém tentou cadastrar um e-mail que já tem conta: avisa o dono, sem revelar isso na tela. */
export function accountExistsMessage(to: string, loginUrl: string): EmailMessage {
  return {
    to,
    subject: 'Você já tem uma conta na Agenda Clínica',
    text: `Alguém tentou criar uma conta na Agenda Clínica com este e-mail, mas ele já está cadastrado.\n\nSe foi você, entre pelo link: ${loginUrl}\n\nSe não foi você, ignore este e-mail. Nenhuma conta nova foi criada.`,
    html: layout(
      'Você já tem uma conta',
      ['Alguém tentou criar uma conta na Agenda Clínica com este e-mail, mas ele já está cadastrado.', 'Se não foi você, ignore este e-mail. Nenhuma conta nova foi criada.'],
      { label: 'Entrar na minha conta', url: loginUrl },
    ),
  };
}
