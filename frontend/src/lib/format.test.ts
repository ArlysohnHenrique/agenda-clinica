import { describe, expect, it } from 'vitest';
import { centsToInput, formatCpf, formatPhone, minutesToTime, parseMoney, timeToMinutes, whatsappLink, whatsappLinks } from './format';

describe('dinheiro', () => {
  it('converte texto digitado em centavos', () => {
    expect(parseMoney('150')).toBe(15000);
    expect(parseMoney('150,5')).toBe(15050);
    expect(parseMoney('R$ 1.234,56')).toBe(123456);
    expect(parseMoney('')).toBeNull();
  });

  it('marca como inválido o que não é valor', () => {
    expect(Number.isNaN(parseMoney('abc'))).toBe(true);
    expect(Number.isNaN(parseMoney('150.5'))).toBe(true);
    expect(Number.isNaN(parseMoney('1,234'))).toBe(true);
  });

  it('prepara centavos para edição', () => {
    expect(centsToInput(15050)).toBe('150,50');
    expect(centsToInput(null)).toBe('');
  });
});

describe('formatos brasileiros', () => {
  it('formata CPF e telefones', () => {
    expect(formatCpf('52998224725')).toBe('529.982.247-25');
    expect(formatPhone('11987654321')).toBe('(11) 98765-4321');
    expect(formatPhone('1133334444')).toBe('(11) 3333-4444');
    expect(formatPhone(null)).toBe('—');
  });

  it('converte horários', () => {
    expect(minutesToTime(510)).toBe('08:30');
    expect(timeToMinutes('18:05')).toBe(1085);
  });
});

describe('link do WhatsApp', () => {
  it('monta o link com código do país e mensagem codificada', () => {
    expect(whatsappLink('(11) 98765-4321', 'Olá, tudo bem?')).toBe('https://wa.me/5511987654321?text=Ol%C3%A1%2C%20tudo%20bem%3F');
  });
  it('não monta link para número incompleto', () => {
    expect(whatsappLink('98765-4321', 'oi')).toBeNull();
  });
});

describe('links do WhatsApp para videochamada', () => {
  const desktop = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130';
  const android = 'Mozilla/5.0 (Linux; Android 14) Mobile Chrome/130';

  it('no computador abre o aplicativo instalado, com a mensagem pronta', () => {
    const links = whatsappLinks('(11) 98765-4321', 'Olá! Link: https://meet.google.com/abc', desktop);
    expect(links?.app).toBe('whatsapp://send?phone=5511987654321&text=Ol%C3%A1!%20Link%3A%20https%3A%2F%2Fmeet.google.com%2Fabc');
    expect(links?.web).toBe('https://web.whatsapp.com/send?phone=5511987654321&text=Ol%C3%A1!%20Link%3A%20https%3A%2F%2Fmeet.google.com%2Fabc');
  });
  it('no celular usa o wa.me, que abre o aplicativo do celular', () => {
    expect(whatsappLinks('11987654321', 'oi', android)?.app).toBe('https://wa.me/5511987654321?text=oi');
  });
  it('não monta link para número inválido', () => {
    expect(whatsappLinks('12345', 'oi', desktop)).toBeNull();
  });
});

describe('especialidades', () => {
  it('separa por vírgula, ponto e vírgula ou linha, sem vazios nem repetidas', async () => {
    const { parseSpecialties, specialtiesError } = await import('./format');
    expect(parseSpecialties(' TCC, Ansiedade;  ;Casais\nTCC ')).toEqual(['TCC', 'Ansiedade', 'Casais']);
    expect(specialtiesError('a,b')).toBeNull();
    expect(specialtiesError(Array.from({ length: 11 }, (_, i) => `x${i}`).join(','))).toContain('10');
    expect(specialtiesError('x'.repeat(61))).toContain('60');
  });
});
