import { useLayoutEffect } from 'react';

/**
 * Páginas para quem ainda não entrou (apresentação, entrar, criar conta) usam sempre o visual Sálvia.
 * Ao sair delas, volta o que havia antes (o sistema aplica o tema escolhido pela pessoa).
 */
export function usePublicTheme() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const previous = root.dataset.theme;
    root.dataset.theme = 'salvia';
    return () => {
      if (previous) root.dataset.theme = previous;
      else delete root.dataset.theme;
    };
  }, []);
}
