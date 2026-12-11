import { describe, it, expect } from 'vitest';
import crypto from 'crypto';
import { assinaturaPluggyValida } from './pluggyWebhookSignature.js';

const segredo = 'segredo-de-teste';
const rawBody = Buffer.from('{"event":"item/updated","itemId":"item-1"}');
const agora = 1_800_000_000_000;
const t = String(agora / 1000);

function assinar(corpo, ts = t, s = segredo) {
  return crypto.createHmac('sha256', s).update(`${ts}.`).update(corpo).digest('hex');
}

describe('assinaturaPluggyValida', () => {
  it('aceita uma assinatura correta e recente', () => {
    const cabecalho = `t=${t},v1=${assinar(rawBody)}`;
    expect(assinaturaPluggyValida({ cabecalho, rawBody, segredo, agora })).toBe(true);
  });

  it('rejeita quando o corpo foi alterado', () => {
    const cabecalho = `t=${t},v1=${assinar(rawBody)}`;
    const outroCorpo = Buffer.from('{"event":"item/updated","itemId":"item-2"}');
    expect(assinaturaPluggyValida({ cabecalho, rawBody: outroCorpo, segredo, agora })).toBe(false);
  });

  it('rejeita assinatura feita com outro segredo', () => {
    const cabecalho = `t=${t},v1=${assinar(rawBody, t, 'outro')}`;
    expect(assinaturaPluggyValida({ cabecalho, rawBody, segredo, agora })).toBe(false);
  });

  it('rejeita assinatura com mais de 5 minutos (replay)', () => {
    const velho = String(agora / 1000 - 6 * 60);
    const cabecalho = `t=${velho},v1=${assinar(rawBody, velho)}`;
    expect(assinaturaPluggyValida({ cabecalho, rawBody, segredo, agora })).toBe(false);
  });

  it('rejeita cabeçalho ausente ou malformado', () => {
    expect(assinaturaPluggyValida({ cabecalho: undefined, rawBody, segredo, agora })).toBe(false);
    expect(assinaturaPluggyValida({ cabecalho: 'lixo', rawBody, segredo, agora })).toBe(false);
    expect(assinaturaPluggyValida({ cabecalho: `t=${t}`, rawBody, segredo, agora })).toBe(false);
  });
});
