-- =====================================================================
-- Migration : Contacts LinkedIn par entreprise (recherche X-ray Google via Serper.dev)
-- À exécuter UNE FOIS dans Supabase > SQL Editor.
-- =====================================================================

CREATE TABLE IF NOT EXISTS linkedin_contacts (
  id BIGSERIAL PRIMARY KEY,
  prospect_id BIGINT NOT NULL REFERENCES prospects(id) ON DELETE CASCADE,
  nom TEXT NOT NULL,
  poste TEXT,
  linkedin_url TEXT NOT NULL,
  extrait TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (prospect_id, linkedin_url)
);

CREATE INDEX IF NOT EXISTS idx_linkedin_contacts_prospect ON linkedin_contacts(prospect_id);

-- Le serveur utilise la clé service role : on bloque l'accès direct depuis le navigateur
ALTER TABLE linkedin_contacts ENABLE ROW LEVEL SECURITY;

-- Date de la dernière recherche LinkedIn (évite de payer deux fois la même recherche)
ALTER TABLE prospects ADD COLUMN IF NOT EXISTS linkedin_searched_at TIMESTAMPTZ;
