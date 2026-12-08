import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BrandIcon, BrandName } from '@/components/brand/Brand';
import { OPEN_COOKIE_PREFERENCES } from '@/components/CookieConsent';

/** Dados do responsável pelo SensPsi (aparecem nas duas páginas). */
const COMPANY = 'SensPsi Software de Gestão';
const CONTACT = 'sens.psi.oficial@gmail.com';
const FORUM = 'Muriaé, Minas Gerais';
const TERMS_UPDATED = '7 de dezembro de 2026';
const PRIVACY_UPDATED = '8 de dezembro de 2026';

function LegalLayout({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-6 py-4">
          <Link to="/conheca" className="flex items-center gap-2.5 text-[18px]">
            <BrandIcon className="size-9" />
            <BrandName />
          </Link>
          <nav className="flex gap-4 text-sm text-slate-600">
            <Link to="/privacidade" className="hover:text-slate-900">
              Privacidade
            </Link>
            <Link to="/termos" className="hover:text-slate-900">
              Termos
            </Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-6 py-10">
        <article className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-10">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{title}</h1>
          <p className="mt-2 text-sm text-slate-500">Última atualização: {updated}</p>
          <div className="mt-8 space-y-8 text-[15px] leading-relaxed text-slate-700">{children}</div>
        </article>
        <p className="mt-6 text-center text-xs text-slate-500">
          {COMPANY} · <a href={`mailto:${CONTACT}`} className="hover:text-slate-800">{CONTACT}</a>
        </p>
      </main>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      {children}
    </section>
  );
}

function List({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-1.5 pl-5">{children}</ul>;
}

const Mail = () => (
  <a href={`mailto:${CONTACT}`} className="font-medium text-brand-700 hover:underline">
    {CONTACT}
  </a>
);

// ------------------------------------------------------------------ Política de Privacidade

export function PrivacyPage() {
  return (
    <LegalLayout title="Política de Privacidade" updated={PRIVACY_UPDATED}>
      <p>
        Esta política explica como o <strong>SensPsi</strong>, sistema de gestão de consultórios de psicologia oferecido por {COMPANY}, trata dados
        pessoais, de acordo com a Lei Geral de Proteção de Dados (Lei nº 13.709/2018, "LGPD").
      </p>

      <Section title="1. Quem somos e papéis na LGPD">
        <List>
          <li>
            <strong>Dados das contas</strong> (profissionais, recepcionistas e responsáveis pelas clínicas que usam o SensPsi): o SensPsi é o{' '}
            <strong>controlador</strong>.
          </li>
          <li>
            <strong>Dados dos pacientes</strong> cadastrados por uma clínica ou profissional: a clínica ou o profissional é o{' '}
            <strong>controlador</strong> e o SensPsi é o <strong>operador</strong>, tratando esses dados apenas para prestar o serviço contratado e
            seguindo as instruções de quem os cadastrou. Pedidos de pacientes sobre os próprios dados devem ser feitos primeiro à clínica ou ao
            profissional que os atende; o sistema oferece a eles ferramentas para exportar e anonimizar esses dados.
          </li>
        </List>
      </Section>

      <Section title="2. Dados que tratamos">
        <p>
          <strong>Das contas de usuário:</strong> nome, e-mail, senha (guardada apenas como resumo criptográfico, nunca em texto), nome da clínica,
          especialidade, telefone e demais dados de perfil que o usuário preencher, além de registros técnicos de acesso (data, hora, endereço IP e
          navegador) usados para segurança e auditoria.
        </p>
        <p>
          <strong>Dos pacientes (inseridos pela clínica):</strong> dados de identificação e contato (como nome, CPF, telefone, e-mail e data de
          nascimento), agenda de atendimentos, informações financeiras dos atendimentos, respostas de formulários enviados pela clínica e registros de
          prontuário. Registros de prontuário são dados pessoais sensíveis de saúde.
        </p>
        <p>
          <strong>De pagamento:</strong> os pagamentos são processados pelo Mercado Pago. O SensPsi não recebe nem guarda números de cartão; recebe
          apenas a confirmação e o valor do pagamento.
        </p>
      </Section>

      <Section title="3. Para que usamos os dados">
        <List>
          <li>Prestar o serviço: agenda, cadastro de pacientes, prontuário, cobranças, formulários, lembretes e relatórios da clínica.</li>
          <li>Criar e proteger a conta: login, confirmação de e-mail, recuperação de senha e prevenção de acessos indevidos.</li>
          <li>Enviar mensagens do próprio serviço, como confirmações, lembretes de consulta e avisos de segurança.</li>
          <li>Cobrar a assinatura do SensPsi e cumprir obrigações legais.</li>
          <li>Manter trilhas de auditoria de quem acessou ou alterou dados, como exige a boa prática no tratamento de dados de saúde.</li>
        </List>
        <p>
          As bases legais são a execução do contrato com o usuário, o cumprimento de obrigação legal, o exercício regular de direitos, o legítimo
          interesse em manter o serviço seguro e, para dados de saúde dos pacientes, a tutela da saúde exercida pelo profissional responsável (art.
          11 da LGPD). O SensPsi <strong>não vende</strong> dados pessoais e não os usa para publicidade.
        </p>
      </Section>

      <Section title="4. Dados de contas Google">
        <p>Alguns recursos opcionais usam uma conta Google, somente se o usuário escolher conectá-la:</p>
        <List>
          <li>
            <strong>Salas do Google Meet:</strong> o profissional pode conectar a própria conta Google. Usamos o endereço de e-mail da conta (para
            mostrar qual está conectada) e a permissão de criar e editar eventos da agenda, apenas para criar, remarcar e excluir os eventos dos
            atendimentos marcados no SensPsi, com a sala do Meet. Não lemos outros eventos da agenda.
          </li>
          <li>
            <strong>Backup no Google Drive:</strong> a administração do SensPsi pode conectar uma conta Google para guardar cópias de segurança
            criptografadas. Usamos a permissão de acesso apenas aos arquivos criados pelo próprio SensPsi; o restante do Drive não fica visível ao
            sistema.
          </li>
        </List>
        <p>
          A autorização do Google fica guardada de forma criptografada e pode ser removida a qualquer momento no próprio SensPsi ou nas configurações
          da conta Google. Os dados recebidos do Google não são vendidos, não são usados para publicidade e não são repassados a terceiros, exceto
          quando necessário para prestar esses recursos ou cumprir a lei.
        </p>
        <p>
          O uso e a transferência, pelo SensPsi, de informações recebidas das APIs do Google seguem a{' '}
          <a
            href="https://developers.google.com/terms/api-services-user-data-policy"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-brand-700 hover:underline"
          >
            Política de Dados do Usuário dos Serviços de API do Google
          </a>
          , incluindo os requisitos de Uso Limitado.
        </p>
      </Section>

      <Section title="5. Com quem compartilhamos">
        <p>Somente com fornecedores necessários para o funcionamento do serviço, que tratam os dados em nosso nome:</p>
        <List>
          <li>Hospedagem do sistema e do banco de dados em provedor de nuvem (Railway).</li>
          <li>Envio de e-mails do sistema (Brevo).</li>
          <li>Pagamentos (Mercado Pago).</li>
          <li>Mensagens de lembrete por WhatsApp, quando a clínica ativa esse recurso.</li>
          <li>Google, nos recursos opcionais descritos no item 4 e, com a sua permissão, na medição de anúncios descrita no item 8.</li>
        </List>
        <p>
          Alguns desses fornecedores podem armazenar dados em servidores fora do Brasil; nesses casos a transferência ocorre para a execução do
          contrato e com as garantias exigidas pela LGPD. Também podemos fornecer dados quando exigido por lei ou por ordem de autoridade competente.
        </p>
      </Section>

      <Section title="6. Segurança">
        <List>
          <li>Conexão sempre criptografada (HTTPS).</li>
          <li>Registros de prontuário criptografados no banco de dados (AES-256).</li>
          <li>Senhas guardadas apenas como resumo criptográfico (Argon2) e bloqueio após tentativas erradas.</li>
          <li>Acesso por perfil: cada pessoa da clínica vê apenas o que a função dela permite.</li>
          <li>Trilha de auditoria de acessos e alterações.</li>
          <li>Cópias de segurança criptografadas e protegidas por senha.</li>
          <li>Área administrativa protegida por verificação em duas etapas.</li>
        </List>
        <p>
          Nenhum sistema é totalmente imune a incidentes. Se ocorrer um incidente de segurança que possa trazer risco relevante, comunicaremos os
          afetados e a Autoridade Nacional de Proteção de Dados (ANPD), como determina a LGPD.
        </p>
      </Section>

      <Section title="7. Por quanto tempo guardamos">
        <List>
          <li>Dados da conta e da clínica: enquanto a conta existir. Depois de um pedido de exclusão, são apagados ou anonimizados, salvo o que a lei obrigue a guardar.</li>
          <li>
            Dados de pacientes: pelo tempo definido pela clínica ou pelo profissional, que é responsável por respeitar os prazos legais e éticos de
            guarda de prontuário da sua profissão.
          </li>
          <li>Trilhas de auditoria e registros de acesso: pelo prazo necessário à segurança e ao cumprimento de obrigações legais.</li>
          <li>Cópias de segurança: substituídas periodicamente pelas mais recentes.</li>
        </List>
      </Section>

      <Section title="8. Cookies">
        <p>O SensPsi usa cookies essenciais, necessários para manter a sessão de login e proteger os formulários.</p>
        <p>
          Somente se você permitir, no aviso de cookies, usamos também o Google Tag Manager e o Google Ads para saber quais anúncios trazem novos
          usuários (por exemplo, quantas contas foram criadas a partir de um anúncio). Essa medição funciona apenas nas páginas públicas
          (apresentação, cadastro, entrada e estes textos legais). Ela nunca é carregada dentro do sistema nem nas páginas usadas pelos pacientes, e
          não recebe dados de pacientes, prontuários ou atendimentos.
        </p>
        <p>
          Se você recusar, nada disso é carregado e o SensPsi funciona normalmente. Você pode mudar sua escolha a qualquer momento:{' '}
          <button
            type="button"
            className="font-medium text-brand-700 underline"
            onClick={() => window.dispatchEvent(new Event(OPEN_COOKIE_PREFERENCES))}
          >
            preferências de cookies
          </button>
          .
        </p>
      </Section>

      <Section title="9. Seus direitos">
        <p>
          Pela LGPD, você pode pedir: confirmação de que tratamos seus dados, acesso, correção, anonimização, bloqueio ou eliminação de dados
          desnecessários, portabilidade, informação sobre compartilhamentos, revogação do consentimento e eliminação dos dados tratados com base nele.
          Também pode reclamar à ANPD.
        </p>
        <p>
          Para exercer esses direitos, escreva para <Mail />. Pacientes devem procurar primeiro a clínica ou o profissional que os atende; quando
          o pedido chegar a nós, vamos encaminhá-lo a eles.
        </p>
      </Section>

      <Section title="10. Encarregado e contato">
        <p>
          O encarregado pelo tratamento de dados pessoais (DPO) é o próprio responsável pelo SensPsi. Contato: <Mail />.
        </p>
      </Section>

      <Section title="11. Mudanças nesta política">
        <p>
          Esta política pode ser atualizada. A data da última atualização fica no topo da página; mudanças relevantes serão avisadas aos usuários
          pelo sistema ou por e-mail.
        </p>
      </Section>
    </LegalLayout>
  );
}

// ------------------------------------------------------------------ Termos de Uso

export function TermsPage() {
  return (
    <LegalLayout title="Termos de Uso" updated={TERMS_UPDATED}>
      <p>
        Estes termos regulam o uso do <strong>SensPsi</strong>, sistema on-line de gestão de consultórios de psicologia oferecido por {COMPANY}. Ao
        criar uma conta ou usar o sistema, você concorda com estes termos e com a{' '}
        <Link to="/privacidade" className="font-medium text-brand-700 hover:underline">
          Política de Privacidade
        </Link>
        .
      </p>

      <Section title="1. O serviço">
        <p>
          O SensPsi oferece agenda, cadastro de pacientes, prontuário eletrônico, cobranças, formulários, lembretes e relatórios para profissionais e
          clínicas. O serviço é fornecido pela internet, no estado em que se encontra, e pode receber melhorias e mudanças ao longo do tempo.
        </p>
      </Section>

      <Section title="2. Conta e acesso">
        <List>
          <li>Você deve informar dados verdadeiros no cadastro e mantê-los atualizados.</li>
          <li>Você é responsável por guardar sua senha e por tudo o que for feito com o seu acesso.</li>
          <li>O responsável pela clínica decide quem da equipe tem acesso e com qual perfil.</li>
          <li>Avise-nos imediatamente em caso de suspeita de uso indevido da sua conta.</li>
        </List>
      </Section>

      <Section title="3. Responsabilidades do profissional e da clínica">
        <List>
          <li>
            A clínica ou o profissional é o responsável (controlador, pela LGPD) pelos dados dos pacientes que cadastra: deve ter base legal para
            tratá-los, informar os pacientes e atender aos pedidos deles.
          </li>
          <li>
            O conteúdo clínico, as decisões profissionais e o cumprimento das normas éticas da profissão, incluindo as regras de guarda e sigilo do
            prontuário, são de responsabilidade do profissional.
          </li>
          <li>É proibido usar o sistema para atividades ilegais, para enviar mensagens não solicitadas ou para tentar acessar dados de outras clínicas.</li>
        </List>
      </Section>

      <Section title="4. Planos, pagamento e período de teste">
        <List>
          <li>
            Existe um plano Gratuito, com limites, e planos pagos (mensais ou anuais). Os preços e o que cada plano inclui ficam na página de planos do
            sistema.
          </li>
          <li>Contas novas podem receber um período de teste gratuito de um plano pago, sem necessidade de cartão.</li>
          <li>O pagamento é feito antecipadamente, por Pix ou cartão, pelo Mercado Pago, e libera o plano pelo período contratado.</li>
          <li>
            <strong>Não há renovação automática nem cobrança recorrente:</strong> ao fim do período pago, a conta volta ao plano Gratuito, sem perder
            os dados cadastrados, até que um novo pagamento seja feito.
          </li>
          <li>Mudanças de preço valem apenas para pagamentos feitos depois da mudança.</li>
        </List>
      </Section>

      <Section title="5. Cancelamento e reembolso">
        <List>
          <li>
            <strong>Direito de arrependimento:</strong> conforme o art. 49 do Código de Defesa do Consumidor, você pode desistir da contratação em até
            7 (sete) dias contados do pagamento, com devolução integral do valor pago. Basta pedir pelo e-mail <Mail />.
          </li>
          <li>
            Depois desse prazo, você pode deixar de usar o plano pago quando quiser, sem multa e sem fidelidade: como não há renovação automática,
            nenhuma nova cobrança é feita. O plano continua ativo até o fim do período já pago.
          </li>
          <li>Pedidos de reembolso em outras situações são analisados conforme o Código de Defesa do Consumidor.</li>
          <li>
            Você pode pedir a exclusão da conta pelo e-mail <Mail />. Antes, recomendamos exportar os dados de que precisar; a clínica é responsável
            por cumprir os prazos legais de guarda do prontuário.
          </li>
        </List>
      </Section>

      <Section title="6. Disponibilidade e cópias de segurança">
        <p>
          Trabalhamos para manter o SensPsi disponível e fazemos cópias de segurança regulares, mas podem ocorrer interrupções para manutenção ou por
          falhas de fornecedores e da internet. Sempre que possível, manutenções programadas serão avisadas com antecedência.
        </p>
      </Section>

      <Section title="7. Suspensão da conta">
        <p>
          Podemos suspender o acesso de quem violar estes termos ou a lei, ou colocar em risco a segurança do sistema e de outros usuários, avisando
          o titular da conta sempre que possível.
        </p>
      </Section>

      <Section title="8. Limitação de responsabilidade">
        <p>
          Respeitados os direitos garantidos pelo Código de Defesa do Consumidor, o SensPsi não responde pelo uso que o profissional ou a clínica fazem
          das informações registradas, por decisões clínicas, nem por falhas de serviços de terceiros (como bancos, Mercado Pago, Google ou WhatsApp)
          fora do nosso controle.
        </p>
      </Section>

      <Section title="9. Propriedade intelectual">
        <p>
          O sistema, a marca SensPsi e seus elementos visuais pertencem a {COMPANY}. Os dados cadastrados pelos usuários continuam sendo deles e da
          clínica.
        </p>
      </Section>

      <Section title="10. Mudanças nestes termos">
        <p>
          Estes termos podem ser atualizados. A data da última atualização fica no topo da página; mudanças relevantes serão avisadas pelo sistema ou
          por e-mail antes de entrarem em vigor.
        </p>
      </Section>

      <Section title="11. Lei aplicável e foro">
        <p>
          Estes termos seguem as leis brasileiras. Fica eleito o foro da comarca de {FORUM}, ressalvado o direito do consumidor de propor ações no
          foro do seu domicílio, conforme o Código de Defesa do Consumidor.
        </p>
      </Section>

      <Section title="12. Contato">
        <p>
          Dúvidas, pedidos de suporte, arrependimento ou cancelamento: <Mail />.
        </p>
      </Section>
    </LegalLayout>
  );
}
