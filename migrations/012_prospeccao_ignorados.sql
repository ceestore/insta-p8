-- =========================================================================
-- CRM de prospecção: números que NÃO são leads (contatos salvos no telefone, amigos, clientes).
-- O webhook do WhatsApp não guarda nada do que chega desses números.
-- Safe to run more than once. Run in Supabase -> SQL Editor.
--
-- chave: DDD + os 8 últimos dígitos (phoneKey em lib/prospects.ts), para valer com e sem o nono dígito. Sem nome do contato.
-- =========================================================================

CREATE TABLE IF NOT EXISTS public.prospect_ignored (
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  chave TEXT NOT NULL CHECK (chave ~ '^[0-9]{8,10}$'),
  origem TEXT NOT NULL DEFAULT 'painel',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, chave)
);

ALTER TABLE public.prospect_ignored ENABLE ROW LEVEL SECURITY;
