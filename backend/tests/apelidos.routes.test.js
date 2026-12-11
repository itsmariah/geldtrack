import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createTestApp } from './testApp.js';
import { makeToken } from './makeToken.js';

// Mesmo padrão dos outros testes de rota: vi.spyOn no singleton real do Prisma.
const prisma = require('../database/db');
const app = createTestApp();
const token = makeToken(7);

beforeEach(() => {
  vi.spyOn(prisma.usuario, 'findUnique').mockResolvedValue({ tokenVersion: 0, familiaId: 1, papelFamilia: 'dono' });
});
afterEach(() => vi.restoreAllMocks());

describe('GET /api/apelidos', () => {
  it('exige login', async () => {
    const res = await request(app).get('/api/apelidos');
    expect(res.status).toBe(401);
  });

  it('lista só os apelidos da família do token', async () => {
    const findSpy = vi.spyOn(prisma.apelidoDescricao, 'findMany').mockResolvedValue([{ chave: 'manaira', descricao: 'Restaurante Manaíra', categoria: null }]);
    const res = await request(app).get('/api/apelidos?familiaId=999').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ chave: 'manaira', descricao: 'Restaurante Manaíra', categoria: null }]);
    expect(findSpy.mock.calls[0][0].where).toEqual({ familiaId: 1 });
  });
});

describe('PUT /api/apelidos', () => {
  it('faz upsert na família do token e remove o que foi pedido', async () => {
    const upsertSpy = vi.spyOn(prisma.apelidoDescricao, 'upsert').mockReturnValue({});
    const deleteSpy = vi.spyOn(prisma.apelidoDescricao, 'deleteMany').mockReturnValue({});
    vi.spyOn(prisma, '$transaction').mockResolvedValue([]);

    const res = await request(app)
      .put('/api/apelidos')
      .set('Authorization', `Bearer ${token}`)
      .send({
        salvar: [
          { chave: 'renilde barros e silva', descricao: 'Diarista ', categoria: 'Moradia' },
          { chave: 'renilde barros e silva', descricao: 'Faxina' }, // repetida: vale a última
        ],
        remover: ['manaira'],
      });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ salvos: 1, removidos: 1 });
    expect(upsertSpy).toHaveBeenCalledTimes(1);
    expect(upsertSpy.mock.calls[0][0]).toEqual({
      where: { familiaId_chave: { familiaId: 1, chave: 'renilde barros e silva' } },
      create: { familiaId: 1, chave: 'renilde barros e silva', descricao: 'Faxina', categoria: null },
      update: { descricao: 'Faxina', categoria: null },
    });
    expect(deleteSpy.mock.calls[0][0]).toEqual({ where: { familiaId: 1, chave: { in: ['manaira'] } } });
  });

  it('grava o texto do extrato quando vem, e não apaga o gravado quando não vem (edição pelo perfil)', async () => {
    const upsertSpy = vi.spyOn(prisma.apelidoDescricao, 'upsert').mockReturnValue({});
    vi.spyOn(prisma, '$transaction').mockResolvedValue([]);
    await request(app).put('/api/apelidos').set('Authorization', `Bearer ${token}`)
      .send({ salvar: [{ chave: 'manaira', descricao: 'Restaurante', textoExtrato: ' MANAIRA LTDA ' }, { chave: 'uber', descricao: 'Uber' }] });
    expect(upsertSpy.mock.calls[0][0].update).toEqual({ descricao: 'Restaurante', categoria: null, textoExtrato: 'MANAIRA LTDA' });
    expect(upsertSpy.mock.calls[1][0].update).toEqual({ descricao: 'Uber', categoria: null });
  });

  it('recusa entrada inválida (400) sem gravar', async () => {
    const txSpy = vi.spyOn(prisma, '$transaction');
    const res = await request(app).put('/api/apelidos').set('Authorization', `Bearer ${token}`).send({ salvar: [{ chave: 'Com Maiúscula', descricao: 'x' }] });
    expect(res.status).toBe(400);
    expect(txSpy).not.toHaveBeenCalled();
  });
});
