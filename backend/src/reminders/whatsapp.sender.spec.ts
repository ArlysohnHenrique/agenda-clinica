import { describe, expect, it } from '@jest/globals';
import { toInternationalBR } from './whatsapp.sender';

describe('telefone para WhatsApp', () => {
  it('acrescenta o código do Brasil', () => {
    expect(toInternationalBR('(11) 98765-4321')).toBe('5511987654321');
    expect(toInternationalBR('1133334444')).toBe('551133334444');
  });
  it('mantém números já internacionais', () => {
    expect(toInternationalBR('+55 11 98765-4321')).toBe('5511987654321');
  });
  it('recusa números incompletos', () => {
    expect(toInternationalBR('98765-4321')).toBeNull();
  });
});
