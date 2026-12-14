-- =========================================================================
-- CRM de prospecção (painel → Prospecção): empresas abordadas pelo WhatsApp e o histórico das conversas.
-- Safe to run more than once. Run in Supabase -> SQL Editor.
--
-- etapa:
--   encontrado → lead achado, ainda sem mensagem
--   enviado    → primeira mensagem enviada
--   respondeu  → a pessoa respondeu
--   reuniao    → reunião marcada (reuniao_em)
--   proposta   → proposta enviada
--   fechado    → virou cliente
--   perdido    → não vai seguir
-- telefone: só dígitos, com DDI (ex.: 5511912345678). Único por conta.
-- =========================================================================

CREATE TABLE IF NOT EXISTS public.prospects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  empresa TEXT NOT NULL DEFAULT '',
  nicho TEXT,
  telefone TEXT NOT NULL CHECK (telefone ~ '^[0-9]{8,15}$'),
  site TEXT,
  cidade TEXT,
  angulo TEXT,
  problema TEXT,
  mensagem_inicial TEXT,
  etapa TEXT NOT NULL DEFAULT 'encontrado'
    CHECK (etapa IN ('encontrado', 'enviado', 'respondeu', 'reuniao', 'proposta', 'fechado', 'perdido')),
  proximo_followup DATE,
  reuniao_em TIMESTAMPTZ,
  notas TEXT,
  enviado_em TIMESTAMPTZ,
  ultima_resposta_em TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_prospects_user_telefone UNIQUE (user_id, telefone)
);

CREATE INDEX IF NOT EXISTS idx_prospects_user_etapa ON public.prospects (user_id, etapa);
ALTER TABLE public.prospects ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.prospect_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prospect_id UUID REFERENCES public.prospects(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  direcao TEXT NOT NULL CHECK (direcao IN ('saida', 'entrada')),
  texto TEXT NOT NULL DEFAULT '',
  -- Remetente quando a mensagem chega de um número que não está na lista (prospect_id vazio).
  telefone TEXT,
  wa_message_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_prospect_messages_wa_id UNIQUE (wa_message_id)
);

CREATE INDEX IF NOT EXISTS idx_prospect_messages_prospect ON public.prospect_messages (prospect_id, created_at);
CREATE INDEX IF NOT EXISTS idx_prospect_messages_user ON public.prospect_messages (user_id, created_at);
ALTER TABLE public.prospect_messages ENABLE ROW LEVEL SECURITY;
