import { Navigate, Route, Routes, useSearchParams } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext';
import { RequireAuth, RequireGuest, RequireRole } from './auth/guards';
import { AppLayout } from './components/layout/AppLayout';
import { CookieConsent } from './components/CookieConsent';
import { AgendaPage } from './pages/AgendaPage';
import { ConfirmEmailPage } from './pages/ConfirmEmailPage';
import { DashboardPage } from './pages/DashboardPage';
import { FinancePage } from './pages/FinancePage';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { ForgotPasswordPage, NewPasswordPage } from './pages/PasswordResetPages';
import { PatientDetailPage } from './pages/PatientDetailPage';
import { PatientDocumentPage } from './pages/PatientDocumentPage';
import { PatientsPage } from './pages/PatientsPage';
import { PlatformPage } from './pages/PlatformPage';
import { PublicBookingPage } from './pages/PublicBookingPage';
import { PublicFormPage } from './pages/PublicFormPage';
import { PublicPaymentPage } from './pages/PublicPaymentPage';
import { PublicPortalPage } from './pages/PublicPortalPage';
import { ReceiptPage } from './pages/ReceiptPage';
import { RegisterPage } from './pages/RegisterPage';
import { PrivacyPage, TermsPage } from './pages/LegalPages';
import { SettingsPage } from './pages/SettingsPage';
import { SubscriptionPage } from './pages/SubscriptionPage';
import { SuggestionsPage } from './pages/SuggestionsPage';
import { TeamPage } from './pages/TeamPage';

export function App() {
  return (
    <>
      {/* Aviso de cookies e medição dos anúncios: só nas páginas públicas. */}
      <CookieConsent />
      <Routes>
        {/* Página pública do paciente: fica fora do controle de login. */}
        <Route path="/agendar/:slug" element={<PublicBookingPage />} />
        <Route path="/pagar/:token" element={<PublicPaymentPage />} />
        <Route path="/formulario/:token" element={<PublicFormPage />} />
        <Route path="/paciente/:token" element={<PublicPortalPage />} />
        {/* Apresentação do sistema para quem ainda não tem conta. */}
        <Route path="/conheca" element={<LandingPage />} />
        <Route path="/privacidade" element={<PrivacyPage />} />
        <Route path="/termos" element={<TermsPage />} />
        <Route path="*" element={<PrivateApp />} />
      </Routes>
    </>
  );
}

function PrivateApp() {
  return (
    <AuthProvider>
      <Routes>
        <Route element={<RequireGuest />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/cadastro" element={<RegisterPage />} />
          <Route path="/esqueci-senha" element={<ForgotPasswordPage />} />
        </Route>
        {/* Link do e-mail de confirmação: funciona com ou sem alguém logado no navegador. */}
        <Route path="/confirmar-email" element={<ConfirmEmailPage />} />
        <Route path="/nova-senha" element={<NewPasswordPage />} />

        <Route element={<RequireAuth />}>
          {/* Painel da plataforma: o servidor confere a lista de administradores e o 2FA. */}
          <Route path="/plataforma" element={<PlatformPage />} />
          <Route element={<RequireRole roles={['ADMIN', 'RECEPTIONIST']} />}>
            <Route path="/recibo/:id" element={<ReceiptPage />} />
          </Route>
          <Route element={<RequireRole roles={['ADMIN', 'PROFESSIONAL']} />}>
            <Route path="/pacientes/:id/documento" element={<PatientDocumentPage />} />
          </Route>
          <Route element={<AppLayout />}>
            <Route index element={<DashboardPage />} />
            <Route path="agenda" element={<AgendaPage />} />
            <Route path="pacientes" element={<PatientsPage />} />
            <Route path="pacientes/:id" element={<PatientDetailPage />} />
            <Route path="configuracoes" element={<SettingsPage />} />
            <Route path="sugestoes" element={<SuggestionsPage />} />
            <Route path="clinica" element={<OldClinicRedirect />} />
            <Route element={<RequireRole roles={['ADMIN', 'RECEPTIONIST']} />}>
              <Route path="financeiro" element={<FinancePage />} />
            </Route>
            <Route element={<RequireRole roles={['ADMIN']} />}>
              <Route path="equipe" element={<TeamPage />} />
              <Route path="assinatura" element={<SubscriptionPage />} />
            </Route>
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}

/** A antiga página "Configurações da clínica" virou abas em Configurações (links salvos continuam funcionando). */
function OldClinicRedirect() {
  const [params] = useSearchParams();
  const mp = params.get('mercadopago');
  return <Navigate to={mp ? `/configuracoes?aba=pagamentos&mercadopago=${encodeURIComponent(mp)}` : '/configuracoes?aba=clinica'} replace />;
}
