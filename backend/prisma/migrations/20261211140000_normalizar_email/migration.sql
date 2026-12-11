-- O backend passa a gravar e procurar o e-mail sem espaços nas pontas e em minúsculas
-- (utils/normalizarEmail.js). Ajusta os cadastros antigos pro mesmo formato. Se dois
-- cadastros só diferirem em maiúsculas, a migration falha pela unicidade do e-mail —
-- de propósito: esse caso precisa ser resolvido à mão antes.
UPDATE "Usuario" SET "email" = lower(trim("email")) WHERE "email" <> lower(trim("email"));
