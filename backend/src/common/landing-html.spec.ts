import { describe, expect, it } from '@jest/globals';
import { withLandingContent } from './landing-html';

const INDEX = `<!doctype html><html><head><title>SensPsi · Gestão de consultórios de psicologia</title></head><body><div id="root"></div><script type="module" src="/assets/index.js"></script></body></html>`;

describe('withLandingContent', () => {
  it('escreve o nome, a descrição e os links de privacidade e termos dentro do #root', () => {
    const html = withLandingContent(INDEX);
    expect(html).toContain('<meta name="description"');
    expect(html).toMatch(/<div id="root">[\s\S]*SensPsi[\s\S]*href="\/privacidade"[\s\S]*href="\/termos"[\s\S]*<\/div><script/);
    expect(html).toContain('<script type="module" src="/assets/index.js"></script>');
    // Sem script dentro do HTML: a política de segurança (CSP) do site bloquearia.
    expect(html.match(/<script/g)).toHaveLength(1);
  });
});
