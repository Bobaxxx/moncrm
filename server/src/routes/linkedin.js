import { Router } from 'express';
import { supabase } from '../db/database.js';
import { getOffre } from '../utils/offre.js';
import {
  findCompanyContacts, isLinkedinConfigured, LinkedinFatalError, NOT_CONFIGURED_MESSAGE
} from '../services/linkedinSearch.js';

// Recherche des contacts LinkedIn par entreprise.
// Sur Vercel une requête ne peut pas tourner en arrière-plan : la page envoie les
// entreprises par petits lots (POST /batch) et affiche la progression au fil des lots.

const router = Router();
const MAX_BATCH = 5;

const readFilter = (src = {}, req) => ({
  offre: getOffre(req),
  import_id: src.import_id || undefined,
  category: src.category || undefined,
  retry: src.retry === true || src.retry === 'true',
  // Début de la recherche en cours : en mode "relancer", on ne refait pas ce qui a été cherché depuis
  before: src.before || undefined
});

const buildTargetQuery = (filter, columns, options) => {
  let query = filter.category
    ? supabase.from('prospects').select(`${columns}, import_history!inner(category)`, options).eq('import_history.category', filter.category)
    : supabase.from('prospects').select(columns, options);
  query = query.eq('offre', filter.offre);
  if (filter.import_id) query = query.eq('import_id', filter.import_id);
  return query;
};

const onlyPending = (query, filter) => (filter.retry && filter.before
  ? query.or(`linkedin_searched_at.is.null,linkedin_searched_at.lt.${filter.before}`)
  : query.is('linkedin_searched_at', null));

// Recherche + enregistrement pour un prospect
const searchAndSave = async (prospect) => {
  const { query, contacts } = await findCompanyContacts(prospect);
  if (contacts.length) {
    const { error } = await supabase.from('linkedin_contacts').upsert(
      contacts.map(c => ({ ...c, prospect_id: prospect.id })),
      { onConflict: 'prospect_id,linkedin_url', ignoreDuplicates: true }
    );
    if (error) throw error;
  }
  return { query, contacts };
};

const markSearched = (id) => supabase.from('prospects')
  .update({ linkedin_searched_at: new Date().toISOString() }).eq('id', id);

// GET /api/linkedin/status
router.get('/status', (req, res) => {
  res.json({ configured: isLinkedinConfigured(), message: isLinkedinConfigured() ? null : NOT_CONFIGURED_MESSAGE });
});

// GET /api/linkedin/pending - Entreprises restant à chercher / total de la sélection
router.get('/pending', async (req, res) => {
  try {
    const filter = readFilter(req.query, req);
    const [pending, total] = await Promise.all([
      onlyPending(buildTargetQuery(filter, 'id', { count: 'exact', head: true }), filter),
      buildTargetQuery(filter, 'id', { count: 'exact', head: true })
    ]);
    if (pending.error) throw pending.error;
    if (total.error) throw total.error;
    res.json({ pending: pending.count || 0, total: total.count || 0 });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/linkedin/batch - Cherche le lot suivant d'entreprises de la sélection
router.post('/batch', async (req, res) => {
  if (!isLinkedinConfigured()) return res.status(503).json({ error: NOT_CONFIGURED_MESSAGE });
  try {
    const filter = readFilter(req.body, req);
    const size = Math.min(Number(req.body.size) || MAX_BATCH, MAX_BATCH);
    const { data: targets, error } = await onlyPending(
      buildTargetQuery(filter, 'id, nom_entreprise, ville'), filter
    ).order('id', { ascending: true }).limit(size);
    if (error) throw error;

    const results = [];
    for (const prospect of targets) {
      try {
        const { contacts } = await searchAndSave(prospect);
        results.push({ id: prospect.id, nom_entreprise: prospect.nom_entreprise, found: contacts.length });
      } catch (err) {
        if (err instanceof LinkedinFatalError) {
          return res.status(503).json({ error: err.message, results });
        }
        results.push({ id: prospect.id, nom_entreprise: prospect.nom_entreprise, found: 0, error: err.message });
      }
      // Marqué même en cas d'erreur, pour ne pas boucler indéfiniment sur la même entreprise
      const mark = await markSearched(prospect.id);
      if (mark.error) throw mark.error;
    }
    res.json({ results, done: targets.length < size });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/linkedin/contacts - Entreprises déjà cherchées de la sélection, avec leurs contacts
router.get('/contacts', async (req, res) => {
  try {
    const filter = readFilter(req.query, req);
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await buildTargetQuery(
        filter,
        'id, nom_entreprise, ville, departement, effectif, telephone, statut_appel, linkedin_searched_at, linkedin_contacts(id, nom, poste, linkedin_url, extrait)'
      ).not('linkedin_searched_at', 'is', null)
        .order('nom_entreprise', { ascending: true })
        .range(from, from + 999);
      if (error) throw error;
      rows.push(...data.map(({ import_history, ...p }) => p));
      if (data.length < 1000) break;
    }
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/linkedin/by-prospects?ids=1,2,3 - Contacts de plusieurs prospects (page Appels)
router.get('/by-prospects', async (req, res) => {
  const ids = String(req.query.ids || '').split(',').map(Number).filter(Boolean).slice(0, 200);
  if (!ids.length) return res.json({});
  try {
    const { data, error } = await supabase.from('linkedin_contacts')
      .select('id, prospect_id, nom, poste, linkedin_url')
      .in('prospect_id', ids)
      .order('id', { ascending: true });
    if (error) throw error;
    const byProspect = {};
    for (const c of data) (byProspect[c.prospect_id] ||= []).push(c);
    res.json(byProspect);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/linkedin/prospects/:id/search - Recherche pour une seule entreprise
router.post('/prospects/:id/search', async (req, res) => {
  if (!isLinkedinConfigured()) return res.status(503).json({ error: NOT_CONFIGURED_MESSAGE });
  try {
    const { data: prospect, error } = await supabase.from('prospects')
      .select('id, nom_entreprise, ville').eq('id', req.params.id).single();
    if (error) throw error;
    await searchAndSave(prospect);
    const mark = await markSearched(prospect.id);
    if (mark.error) throw mark.error;
    const { data: contacts, error: e2 } = await supabase.from('linkedin_contacts')
      .select('id, prospect_id, nom, poste, linkedin_url, extrait').eq('prospect_id', prospect.id).order('id');
    if (e2) throw e2;
    res.json({ contacts });
  } catch (error) {
    res.status(error instanceof LinkedinFatalError ? 503 : 500).json({ error: error.message });
  }
});

// DELETE /api/linkedin/contacts/:id - Retire un contact (homonyme, ancien salarié...)
router.delete('/contacts/:id', async (req, res) => {
  const { error } = await supabase.from('linkedin_contacts').delete().eq('id', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ success: true });
});

export default router;
