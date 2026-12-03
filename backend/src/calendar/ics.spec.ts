import { describe, expect, it } from '@jest/globals';
import { buildIcs, escapeIcsText, foldLine, icsDate } from './ics';

describe('arquivo de calendário (iCalendar)', () => {
  it('escapa caracteres especiais', () => {
    expect(escapeIcsText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
  });

  it('formata datas em UTC', () => {
    expect(icsDate(new Date('2026-12-03T12:05:09.123Z'))).toBe('20261203T120509Z');
  });

  it('dobra linhas longas sem passar de 75 bytes (inclusive com acentos)', () => {
    const lines = foldLine(`SUMMARY:${'á'.repeat(80)}`).split('\r\n ');
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  });

  it('monta um calendário válido com quebras CRLF', () => {
    const ics = buildIcs('Clínica', [
      { uid: '1@clinica', start: new Date('2026-12-03T12:00:00Z'), end: new Date('2026-12-03T12:50:00Z'), updatedAt: new Date('2026-12-01T00:00:00Z'), summary: 'Atendimento · A. S.' },
    ]);
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('DTSTART:20261203T120000Z');
    expect(ics).toContain('SUMMARY:Atendimento · A. S.');
  });
});
