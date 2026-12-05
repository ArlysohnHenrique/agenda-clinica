import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/inter';
import '@fontsource-variable/fraunces';
import './index.css';
import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { AppToaster } from './components/ui/AppToaster';
import { ApiError } from './lib/api';

const queryClient: QueryClient = new QueryClient({
  // Depois de qualquer alteração, a tela inteira busca os dados de novo (não só a lista daquela ação):
  // um atendimento marcado mexe também no Painel, na ficha do paciente e no financeiro.
  // Só refaz na hora o que está na tela; o resto é buscado de novo quando for aberto.
  mutationCache: new MutationCache({ onSuccess: () => void queryClient.invalidateQueries() }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Ao voltar para a aba do sistema, busca o que mudou enquanto estava em outra janela.
      refetchOnWindowFocus: true,
      // Não insiste em erros do cliente (4xx); tenta de novo só em falhas de rede/servidor.
      retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
        <AppToaster />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
