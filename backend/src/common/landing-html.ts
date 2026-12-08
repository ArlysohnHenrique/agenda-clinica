/**
 * Conteúdo da página inicial escrito direto no HTML, para quem não roda JavaScript (o verificador de marca do
 * Google, buscadores, prévias de link). Sem isso, esses robôs só veem um <div id="root"> vazio e concluem que
 * o site é "protegido por login". O React substitui esse conteúdo assim que carrega, então para os visitantes
 * nada muda (no máximo um instante antes do site aparecer).
 */

/** Página que recebe o conteúdo: a apresentação (a raiz, para quem não tem sessão, redireciona para ela no servidor). */
export const LANDING_PATHS = new Set(['/conheca']);

const DESCRIPTION =
  'SensPsi é um sistema on-line de gestão de consultórios de psicologia: agenda, cadastro de pacientes, prontuário eletrônico cifrado, cobranças, formulários e lembretes por WhatsApp.';

const STATIC_CONTENT = `
<div style="max-width:720px;margin:0 auto;padding:48px 24px;font-family:Arial,sans-serif;color:#0f172a;line-height:1.6">
  <header style="display:flex;align-items:center;gap:12px">
    <img src="/brand/senspsi-icon-192.png" alt="" width="40" height="40" style="border-radius:24%">
    <h1 style="margin:0;font-size:28px"><span style="color:#124d55">Sens</span><span style="color:#23262b">Psi</span></h1>
  </header>
  <p style="font-size:18px;margin:24px 0 8px"><strong>SensPsi</strong> · Gestão de consultórios de psicologia</p>
  <p>${DESCRIPTION}</p>
  <ul>
    <li>Agenda por profissional, sem conflitos de horário, com agendamento on-line para pacientes.</li>
    <li>Cadastro de pacientes e prontuário eletrônico com criptografia.</li>
    <li>Cobranças por link (Pix e cartão), recibos e controle financeiro.</li>
    <li>Salas do Google Meet para atendimentos on-line e lembretes de consulta.</li>
    <li>Acesso por perfil e registro de quem acessou cada dado, conforme a LGPD.</li>
  </ul>
  <p>
    <a href="/cadastro" style="color:#124d55;font-weight:bold">Criar conta</a> ·
    <a href="/login" style="color:#124d55">Entrar</a>
  </p>
  <footer style="margin-top:32px;font-size:14px;color:#475569">
    <a href="/privacidade" style="color:#124d55">Política de Privacidade</a> ·
    <a href="/termos" style="color:#124d55">Termos de Uso</a> ·
    Contato: <a href="mailto:sens.psi.oficial@gmail.com" style="color:#124d55">sens.psi.oficial@gmail.com</a>
  </footer>
</div>`;

/** index.html da página inicial: com a descrição para buscadores e o conteúdo dentro do #root. */
export function withLandingContent(indexHtml: string): string {
  const withMeta = indexHtml.includes('name="description"')
    ? indexHtml
    : indexHtml.replace('</title>', `</title>\n    <meta name="description" content="${DESCRIPTION}" />`);
  return withMeta.replace('<div id="root"></div>', `<div id="root">${STATIC_CONTENT}</div>`);
}
