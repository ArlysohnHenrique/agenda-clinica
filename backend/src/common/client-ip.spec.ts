import { describe, expect, it } from '@jest/globals';
import type { Request, Response } from 'express';
import { trustedClientIp } from './client-ip';

function run(headers: Record<string, string>): Request {
  const req = { headers, ip: '10.0.0.1', ips: ['10.0.0.1'] } as unknown as Request;
  trustedClientIp('X-Real-IP')(req, {} as Response, () => undefined);
  return req;
}

describe('trustedClientIp', () => {
  it('usa o IP do cabeçalho da hospedagem em req.ip e req.ips', () => {
    const req = run({ 'x-real-ip': '177.10.20.30' });
    expect(req.ip).toBe('177.10.20.30');
    expect(req.ips).toEqual(['177.10.20.30']);
  });

  it('aceita IPv6', () => {
    expect(run({ 'x-real-ip': '2804:14c::1' }).ip).toBe('2804:14c::1');
  });

  it('ignora valor que não é IP e mantém o que o Express calculou', () => {
    expect(run({ 'x-real-ip': '1.2.3.4, 5.6.7.8' }).ip).toBe('10.0.0.1');
    expect(run({ 'x-real-ip': 'qualquer-coisa' }).ip).toBe('10.0.0.1');
    expect(run({}).ip).toBe('10.0.0.1');
  });
});
