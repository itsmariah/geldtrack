// E-mail é guardado e procurado sempre do mesmo jeito: sem espaços nas pontas e em
// minúsculas. Assim "Maria@Gmail.com " e "maria@gmail.com" são a mesma conta — no
// cadastro, no login, no "esqueci minha senha" e ao trocar o e-mail no perfil.
// Valor que não é texto vira undefined (a rota trata como "não informado").
function normalizarEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : undefined;
}

module.exports = { normalizarEmail };
