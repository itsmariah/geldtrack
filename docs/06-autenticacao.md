# 06 — Autenticação (JWT + bcrypt)

## Por que precisamos de autenticação?

Sem autenticação, qualquer pessoa poderia acessar os dados financeiros de qualquer usuário. A autenticação garante que:

1. Apenas usuários cadastrados acessem o sistema
2. Cada usuário veja **apenas suas próprias** transações
3. As senhas fiquem protegidas mesmo se o banco de dados for comprometido

---

## bcrypt — Criptografia de senhas

### O problema com senhas em texto puro

Se guardarmos a senha `"minhasenha"` diretamente no banco, qualquer pessoa com acesso ao banco saberia a senha de todos os usuários.

### Como o bcrypt resolve isso

O bcrypt transforma a senha em um **hash** — uma sequência de caracteres aparentemente aleatória que é impossível de reverter.

```
Senha original:  minhasenha123
        ↓  bcrypt.hash(senha, 10)
Hash gerado:    $2b$10$X8J4k2mN...vQ8z3kL (60 caracteres)
```

### Propriedades importantes do bcrypt

1. **Unidirecional**: dado o hash, é impossível descobrir a senha original
2. **Salted**: mesmo duas senhas iguais geram hashes diferentes (evita ataques de dicionário)
3. **Lento propositalmente**: o fator de custo (10) faz o processo demorar ~100ms, inviabilizando força bruta

### Como usamos no código

**Ao cadastrar (hash):**
```js
const hash = await bcrypt.hash(senha, 10);
// O "10" é o fator de custo (10 rounds de processamento)
await prisma.usuario.create({ data: { nome, email, senha: hash } });
```

**Ao fazer login (comparação):**
```js
const senhaCorreta = await bcrypt.compare(senhaDigitada, hashSalvoNoBanco);
// Retorna true ou false
if (!senhaCorreta) return res.status(401).json({ error: 'Senha incorreta' });
```

> O `bcrypt.compare` reconstrói o processo e compara sem precisar "desfazer" o hash.

---

## JWT — JSON Web Token

### O que é?

JWT (JSON Web Token) é um padrão para transmitir informações de forma segura entre duas partes. No GeldTrack, usamos para **provar que o usuário está autenticado** sem precisar checar o banco a cada requisição.

### Estrutura de um JWT

Um token JWT tem 3 partes separadas por ponto `.`:

```
eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6MSwiaWF0IjoxNzc5MzgwNDY2fQ.assinatura
└──────────────────────────────────┘.└───────────────────────────────────────┘.└────────┘
           HEADER (base64)                       PAYLOAD (base64)               SIGNATURE
        { alg: "HS256",                       { id: 1,
          type: "JWT" }                         iat: 1779380466,
                                                exp: 1779985266 }
```

- **Header**: algoritmo de assinatura (HS256)
- **Payload**: dados (id do usuário, data de criação, data de expiração)
- **Signature**: garante que o token não foi adulterado

> O payload é apenas encodado em Base64, **não criptografado** — pode ser lido por qualquer um. Por isso não colocamos dados sensíveis (como senha) no token.

### Como o JWT é gerado (login)

```js
const token = jwt.sign(
  { id: user.id },             // Payload: o que queremos "embutir"
  process.env.JWT_SECRET,      // Chave secreta para assinar
  { expiresIn: '7d' }          // Expira em 7 dias
);
```

### Como o JWT é verificado (rotas protegidas)

```js
const decoded = jwt.verify(token, process.env.JWT_SECRET);
// Se o token for válido: decoded = { id: 1, iat: ..., exp: ... }
// Se inválido ou expirado: lança uma exceção
req.userId = decoded.id;  // Injeta o ID para usar na rota
```

---

## Fluxo completo de autenticação

### Cadastro

```
Usuário preenche formulário (nome, email, senha)
              ↓
React envia POST /api/auth/register
              ↓
Backend valida os dados
              ↓
bcrypt.hash(senha) → gera hash
              ↓
Salva no banco: { nome, email, hash }
              ↓
jwt.sign({ id }) → gera token
              ↓
Grava o token num cookie httpOnly e retorna { user }
              ↓
React guarda só os dados do usuário (o token ele nem vê)
              ↓
Redireciona para /dashboard
```

### Login

```
Usuário digita email + senha
              ↓
React envia POST /api/auth/login
              ↓
Backend busca usuário pelo e-mail
              ↓
bcrypt.compare(senhaDigitada, hashSalvo)
              ↓
       Igual? → gera JWT → grava no cookie httpOnly → retorna { user }
     Diferente? → retorna 401 Unauthorized
              ↓
React guarda só os dados do usuário (o token ele nem vê)
              ↓
Redireciona para /dashboard
```

### Requisição autenticada (ex: listar transações)

```
O navegador manda o cookie sozinho
(+ cabeçalho X-Requested-With, posto pelo api.js)
              ↓
Express recebe a requisição
              ↓
authMiddleware lê o token do cookie
(ou do header Authorization, no Electron)
              ↓
jwt.verify(token, secret)
              ↓
       Válido? → injeta req.userId → continua
      Inválido? → retorna 401 Unauthorized
              ↓
Route handler executa com req.userId disponível
              ↓
prisma.transacao.findMany({ where: { usuarioId: req.userId } })
              ↓
Retorna apenas as transações daquele usuário
```

---

## Onde o token fica: cookie httpOnly

O token **não fica acessível ao JavaScript da página**. No login, cadastro e troca de senha o backend grava o JWT num cookie `geldtrack_sessao` (`backend/utils/sessao.js`):

| Atributo | Valor | Por quê |
|----------|-------|---------|
| `HttpOnly` | sim | o JavaScript não lê o cookie: um script malicioso injetado na página (XSS) não consegue copiar o token e usá-lo de outro lugar |
| `Secure` | em HTTPS | o cookie nunca trafega sem criptografia |
| `SameSite` | `Lax` | outro site não consegue fazer o navegador mandar o cookie numa requisição que altera dados |
| `Path` | `/api` | só vai nas chamadas à API |
| `Max-Age` | 7 dias | igual à validade do JWT |

O frontend guarda no `localStorage` só os dados do usuário (`user`), pra abrir a tela sem esperar o servidor. Se o cookie tiver expirado, a primeira chamada à API volta 401 e o interceptor do `api.js` manda pro login. **Sair** chama `POST /api/auth/logout`, que apaga o cookie (o JavaScript não consegue apagar um cookie httpOnly).

### Mesmo site: o proxy /api da Vercel

Cookie só funciona bem quando a API está no mesmo site da página: Safari, iPhone e abas anônimas bloqueiam cookies de outro site. Por isso o app web chama sempre `/api` no próprio domínio:

- **produção:** o `frontend/vercel.json` repassa `/api/*` da Vercel para o backend no Render;
- **desenvolvimento:** o proxy do Vite (`vite.config.js`) repassa para `localhost:3001`.

Como as requisições passam por dois proxies (Vercel e Render), o backend roda com `TRUST_PROXY=2` pra enxergar o IP real de quem acessa nos limites de tentativas. O login também tem um limite por e-mail (10 senhas erradas a cada 15 minutos), que vale mesmo pra quem troca de IP.

### Proteção contra CSRF

O navegador manda o cookie sozinho, então o backend precisa saber se a requisição veio do próprio app. Além do `SameSite=Lax`, o `api.js` manda o cabeçalho `X-Requested-With: XMLHttpRequest` em toda requisição, e o `authMiddleware` recusa com **403** qualquer alteração (POST/PUT/PATCH/DELETE) autenticada por cookie sem esse cabeçalho. Um formulário ou imagem de outro site não consegue mandar cabeçalho próprio, e um `fetch` de outro site com ele esbarra no CORS.

### Exceções que ainda usam `Authorization: Bearer`

- **App desktop (Electron):** carrega a página via `file://`, onde cookie não funciona. Lá o token continua no `localStorage` e vai no cabeçalho (`usaTokenLocal` no `api.js`); o backend embutido roda com `ELECTRON=true` e devolve o token no corpo do login.
- **Versão antiga do app em cache:** o PWA só atualiza quando a pessoa aceita o aviso, então a versão anterior (que guardava o token no `localStorage`) ainda pode estar aberta. O backend devolve o token no corpo pra quem não manda o cabeçalho `X-Requested-With`, e continua aceitando `Bearer`. Quando a pessoa abre a versão nova com um token antigo salvo, o `AuthContext` chama `POST /api/auth/sessao`, que troca esse token por um cookie, e o apaga do `localStorage`.

---

## O JWT_SECRET

A variável `JWT_SECRET` é a chave usada para assinar e verificar os tokens. É como uma senha do servidor — se alguém a descobrir, pode criar tokens falsos.

Por isso:
- Fica no arquivo `.env` (não vai para o Git)
- Deve ser uma string longa e aleatória em produção
- Em desenvolvimento usamos um valor simples para facilitar
