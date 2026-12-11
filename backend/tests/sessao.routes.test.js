import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { createTestApp } from './testApp.js';
import { makeToken } from './makeToken.js';

// Sessão em cookie httpOnly (utils/sessao.js) — ver também middleware/auth.js.
const prisma = require('../database/db');
const app = createTestApp();
const APP = { 'X-Requested-With': 'XMLHttpRequest' };

const cookieDe = res => (res.headers['set-cookie'] || []).find(c => c.startsWith('geldtrack_sessao='));

let hash;
beforeEach(async () => {
  hash ??= await bcrypt.hash('123456', 4);
  vi.spyOn(prisma.usuario, 'findUnique').mockResolvedValue({
    id: 1, nome: 'Ana', email: 'ana@example.com', senha: hash, foto: null, tokenVersion: 0, familiaId: 1, papelFamilia: 'dono',
  });
});
afterEach(() => vi.restoreAllMocks());

describe('login com cookie de sessão', () => {
  it('o app web recebe um cookie httpOnly e nenhum token no corpo', async () => {
    const res = await request(app).post('/api/auth/login').set(APP).send({ email: 'ana@example.com', senha: '123456' });

    expect(res.status).toBe(200);
    expect(res.body.token).toBeUndefined();
    expect(res.body.user.email).toBe('ana@example.com');
    const cookie = cookieDe(res);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\/api/);
    expect(cookie).toMatch(/Max-Age=604800/);
  });

  it('a versão antiga do app (sem o cabeçalho) ainda recebe o token no corpo', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'ana@example.com', senha: '123456' });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
  });

  it('login errado não cria cookie', async () => {
    const res = await request(app).post('/api/auth/login').set(APP).send({ email: 'ana@example.com', senha: 'errada' });
    expect(res.status).toBe(401);
    expect(cookieDe(res)).toBeUndefined();
  });
});

describe('requisições autenticadas pelo cookie', () => {
  const cookie = () => `geldtrack_sessao=${makeToken(1, 0)}`;

  it('leitura (GET) funciona só com o cookie', async () => {
    const res = await request(app).get('/api/auth/me').set('Cookie', cookie());
    expect(res.status).toBe(200);
  });

  it('alteração sem o cabeçalho do app é recusada com 403 (proteção contra CSRF)', async () => {
    const res = await request(app).put('/api/auth/profile').set('Cookie', cookie()).send({ nome: 'Outro' });
    expect(res.status).toBe(403);
  });

  it('alteração com o cabeçalho do app passa', async () => {
    vi.spyOn(prisma.usuario, 'update').mockResolvedValue({ id: 1, nome: 'Outro', email: 'ana@example.com', foto: null, tokenVersion: 0 });
    const res = await request(app).put('/api/auth/profile').set('Cookie', cookie()).set(APP).send({ nome: 'Outro' });
    expect(res.status).toBe(200);
  });

  it('o cabeçalho Authorization (Electron) não precisa do cabeçalho do app', async () => {
    vi.spyOn(prisma.usuario, 'update').mockResolvedValue({ id: 1, nome: 'Outro', email: 'ana@example.com', foto: null, tokenVersion: 0 });
    const res = await request(app).put('/api/auth/profile').set('Authorization', `Bearer ${makeToken(1, 0)}`).send({ nome: 'Outro' });
    expect(res.status).toBe(200);
  });

  it('cookie com token inválido dá 401', async () => {
    const res = await request(app).get('/api/auth/me').set('Cookie', 'geldtrack_sessao=lixo');
    expect(res.status).toBe(401);
  });

  it('trocar a senha grava o token novo no cookie, sem mandá-lo no corpo', async () => {
    vi.spyOn(prisma.usuario, 'update').mockResolvedValue({ id: 1, nome: 'Ana', email: 'ana@example.com', foto: null, tokenVersion: 1 });
    const res = await request(app).put('/api/auth/profile').set('Cookie', cookie()).set(APP)
      .send({ senha: 'novaSenha', senhaAtual: '123456' });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeUndefined();
    expect(cookieDe(res)).toBeTruthy();
    expect(cookieDe(res)).not.toContain(makeToken(1, 0));
  });
});

describe('POST /api/auth/logout', () => {
  it('apaga o cookie, mesmo sem sessão válida', async () => {
    const res = await request(app).post('/api/auth/logout').set(APP);
    expect(res.status).toBe(204);
    expect(cookieDe(res)).toMatch(/Expires=Thu, 01 Jan 1970/);
  });
});

describe('POST /api/auth/sessao', () => {
  it('troca o token do cabeçalho (versão antiga) por um cookie', async () => {
    const token = makeToken(1, 0);
    const res = await request(app).post('/api/auth/sessao').set(APP).set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(204);
    expect(cookieDe(res)).toContain(token);
  });

  it('exige login', async () => {
    const res = await request(app).post('/api/auth/sessao').set(APP);
    expect(res.status).toBe(401);
  });
});

describe('limite de tentativas de login por e-mail', () => {
  it('bloqueia a conta depois de 10 senhas erradas, mesmo vindo de IPs diferentes', async () => {
    // trust proxy: cada requisição chega com um IP diferente, então o limite por IP não age.
    const appAtrasDeProxy = createTestApp();
    appAtrasDeProxy.set('trust proxy', true);
    const email = 'limite-por-email@example.com';
    for (let i = 0; i < 10; i++) {
      const res = await request(appAtrasDeProxy).post('/api/auth/login').set('X-Forwarded-For', `10.0.0.${i}`).send({ email, senha: 'errada' });
      expect(res.status).toBe(401);
    }
    const res = await request(appAtrasDeProxy).post('/api/auth/login').set('X-Forwarded-For', '10.0.1.1').send({ email: email.toUpperCase(), senha: 'errada' });
    expect(res.status).toBe(429);
  });
});
