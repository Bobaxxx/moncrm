// Assistant IA du CRM : répond aux questions en langage naturel sur les prospects.
// Le modèle (OpenAI, clé OPENAI_API_KEY) ne voit pas la base directement : il appelle
// les "outils" ci-dessous, tous en lecture seule et limités à l'espace de travail courant.

import { supabase } from '../db/database.js';
import { PIPELINE_STATUTS } from '../utils/offre.js';

// API "Responses" : la seule qui permet au modèle de réfléchir (reasoning) tout en appelant des outils,
// indispensable pour calculer correctement les dates de relance lues dans les notes.
const OPENAI_URL = 'https://api.openai.com/v1/responses';
const DEFAULT_MODEL = 'gpt-5.4-mini';
const MAX_STEPS = 6;          // allers-retours modèle <-> outils par question
const TIME_BUDGET_MS = 50000; // la fonction Vercel est coupée à 60 s
const TIMEZONE = 'Europe/Paris';
// Date à partir de laquelle chaque modification de note est tracée dans activity_logs
const NOTE_LOG_SINCE = '2026-12-06';

export const isAssistantConfigured = () => !!process.env.OPENAI_API_KEY;

export const NOT_CONFIGURED_MESSAGE =
  "Assistant non configuré : ajoutez la variable OPENAI_API_KEY (clé OpenAI) dans Vercel et dans server/.env.";

export class AssistantError extends Error {}

// ---------- Dates (heure de Paris) ----------

const parisOffset = (dateStr) => {
  const part = new Intl.DateTimeFormat('en', { timeZone: TIMEZONE, timeZoneName: 'longOffset' })
    .formatToParts(new Date(`${dateStr}T12:00:00Z`))
    .find(p => p.type === 'timeZoneName');
  return (part?.value || 'GMT+01:00').replace('GMT', '') || '+00:00';
};

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const dayStart = (d) => new Date(`${d}T00:00:00${parisOffset(d)}`).toISOString();
const dayEnd = (d) => new Date(`${d}T23:59:59.999${parisOffset(d)}`).toISOString();

const parisDate = (value) => new Intl.DateTimeFormat('fr-CA', { timeZone: TIMEZONE }).format(new Date(value));
const parisDateTime = (value) => (value
  ? new Intl.DateTimeFormat('fr-FR', { timeZone: TIMEZONE, dateStyle: 'short', timeStyle: 'short' }).format(new Date(value))
  : null);

// ---------- Accès aux données ----------

const clean = (s) => String(s || '').replace(/[,()%]/g, ' ').trim();
const cut = (s, n) => {
  const t = String(s || '').trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
};

const LIST_COLUMNS = 'id, nom_entreprise, ville, departement, telephone, dirigeant, effectif, statut, statut_appel, interet, classement, notes, created_at, updated_at, import_id, import_history(filename, category)';

// Fiche jamais retouchée depuis l'import : updated_at = created_at
const wasEdited = (p) => Math.abs(new Date(p.updated_at) - new Date(p.created_at)) > 5000;

const toRow = (p, notesLength) => ({
  id: p.id,
  nom: p.nom_entreprise,
  ville: p.ville || undefined,
  departement: p.departement || undefined,
  telephone: p.telephone || undefined,
  dirigeant: p.dirigeant || undefined,
  statut_pipeline: p.statut || 'a_contacter',
  statut_appel: p.statut_appel || 'a_appeler',
  interet: p.interet || undefined,
  classement: p.classement || undefined,
  feuille: p.import_history?.filename || undefined,
  dossier: p.import_history?.category || undefined,
  modifiee_le: wasEdited(p) ? parisDateTime(p.updated_at) : 'jamais modifiée',
  notes: p.notes ? cut(p.notes, notesLength) : undefined
});

const fetchPaged = async (build, max) => {
  let all = [];
  for (let from = 0; all.length < max; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw error;
    all = all.concat(data || []);
    if (!data || data.length < 1000) break;
  }
  return all.slice(0, max);
};

const EVENT_LABEL = { call_status_change: 'appel', status_change: 'pipeline', note_change: 'note modifiée' };

const tools = {
  async search_prospects(args, offre) {
    const limit = Math.min(Math.max(Number(args.limit) || 40, 1), 100);
    const join = args.feuille || args.dossier ? 'import_history!inner(filename, category)' : 'import_history(filename, category)';
    let q = supabase.from('prospects')
      .select(LIST_COLUMNS.replace('import_history(filename, category)', join), { count: 'exact' })
      .eq('offre', offre);
    if (args.recherche) {
      const s = clean(args.recherche);
      q = q.or(`nom_entreprise.ilike.%${s}%,ville.ilike.%${s}%,dirigeant.ilike.%${s}%,telephone.ilike.%${s}%`);
    }
    if (args.notes_contiennent) q = q.ilike('notes', `%${clean(args.notes_contiennent)}%`);
    if (args.statut_pipeline) q = q.eq('statut', args.statut_pipeline);
    if (args.statut_appel === 'a_appeler') q = q.or('statut_appel.eq.a_appeler,statut_appel.is.null');
    else if (args.statut_appel) q = q.eq('statut_appel', args.statut_appel);
    if (args.interet) q = q.eq('interet', args.interet);
    if (args.departement) q = q.eq('departement', String(args.departement));
    if (args.feuille) q = q.ilike('import_history.filename', `%${clean(args.feuille)}%`);
    if (args.dossier) q = q.ilike('import_history.category', `%${clean(args.dossier)}%`);
    if (isDate(args.modifiee_du)) q = q.gte('updated_at', dayStart(args.modifiee_du));
    if (isDate(args.modifiee_au)) q = q.lte('updated_at', dayEnd(args.modifiee_au));
    const filtersOnEdit = isDate(args.modifiee_du) || isDate(args.modifiee_au);
    // Sur-échantillonne : les fiches seulement importées dans la période sont écartées ensuite
    const { data, error, count } = await q.order('updated_at', { ascending: false }).limit(filtersOnEdit ? 400 : limit);
    if (error) throw error;
    const rows = filtersOnEdit ? (data || []).filter(wasEdited) : (data || []);
    return {
      total: filtersOnEdit ? rows.length : count,
      affiches: Math.min(rows.length, limit),
      prospects: rows.slice(0, limit).map(p => toRow(p, 300))
    };
  },

  // Prospects déjà travaillés (appelés, avancés dans le pipeline ou notés), avec leurs notes
  async list_worked_prospects(args, offre) {
    const limit = Math.min(Math.max(Number(args.limit) || 150, 1), 200);
    const rows = await fetchPaged(() => {
      let q = supabase.from('prospects').select(LIST_COLUMNS).eq('offre', offre)
        .or('statut_appel.in.(appele,a_rappeler,message_laisse,pas_interesse),statut.not.in.(a_contacter),interet.not.is.null');
      if (isDate(args.modifiee_du)) q = q.gte('updated_at', dayStart(args.modifiee_du));
      if (isDate(args.modifiee_au)) q = q.lte('updated_at', dayEnd(args.modifiee_au));
      return q.order('updated_at', { ascending: false });
    }, 1000);
    const kept = args.inclure_perdus ? rows : rows.filter(p => !['perdu', 'pas_de_budget'].includes(p.statut) && p.statut_appel !== 'pas_interesse');
    return {
      total: kept.length,
      affiches: Math.min(kept.length, limit),
      prospects: kept.slice(0, limit).map(p => toRow(p, 700))
    };
  },

  async get_prospect(args, offre) {
    const id = Number(args.id);
    if (!id) return { erreur: 'id manquant' };
    const { data: p, error } = await supabase.from('prospects')
      .select('*, import_history(filename, category)').eq('id', id).eq('offre', offre).maybeSingle();
    if (error) throw error;
    if (!p) return { erreur: 'Prospect introuvable dans cet espace' };
    const [logs, tasks, contacts] = await Promise.all([
      supabase.from('activity_logs').select('event_type, old_value, new_value, created_at')
        .eq('prospect_id', id).order('created_at', { ascending: false }).limit(40),
      supabase.from('planning_tasks').select('titre, description, date, completed')
        .eq('prospect_id', id).order('date', { ascending: false }).limit(20),
      supabase.from('linkedin_contacts').select('nom, poste').eq('prospect_id', id).limit(15)
    ]);
    return {
      ...toRow(p, 4000),
      adresse: p.adresse || undefined,
      site: p.url_site || undefined,
      activite: p.activite || undefined,
      siren: p.siren || undefined,
      creee_le: parisDateTime(p.created_at),
      historique: (logs.data || []).map(l => ({ date: parisDateTime(l.created_at), type: l.event_type, de: cut(l.old_value, 600), vers: cut(l.new_value, 600) })),
      taches: tasks.data || [],
      contacts_linkedin: contacts.data || []
    };
  },

  // Historique des changements de statut (pipeline et appels) et des modifications de notes
  async get_activity(args, offre) {
    const limit = Math.min(Math.max(Number(args.limit) || 150, 1), 300);
    let q = supabase.from('activity_logs')
      .select('prospect_id, event_type, old_value, new_value, created_at, prospects!inner(nom_entreprise, offre)', { count: 'exact' })
      .eq('prospects.offre', offre)
      .in('event_type', args.type ? [args.type] : ['status_change', 'call_status_change', 'note_change']);
    if (isDate(args.du)) q = q.gte('created_at', dayStart(args.du));
    if (isDate(args.au)) q = q.lte('created_at', dayEnd(args.au));
    if (args.nouveau_statut) q = q.eq('new_value', args.nouveau_statut);
    const { data, error, count } = await q.order('created_at', { ascending: false }).limit(limit);
    if (error) throw error;
    return {
      total: count,
      evenements: (data || []).map(l => ({
        date: parisDateTime(l.created_at),
        prospect_id: l.prospect_id,
        nom: l.prospects?.nom_entreprise,
        type: EVENT_LABEL[l.event_type] || l.event_type,
        // Notes : ancienne et nouvelle version (la différence = ce qui a été écrit ce jour-là)
        de: cut(l.old_value, 500) || undefined,
        vers: cut(l.new_value, 500) || undefined
      }))
    };
  },

  // Tâches et rappels du planning
  async get_tasks(args, offre) {
    let q = supabase.from('planning_tasks')
      .select('id, titre, description, type, date, heure_debut, completed, prospect_id, prospects(nom_entreprise, offre)');
    if (isDate(args.du)) q = q.gte('date', args.du);
    if (isDate(args.au)) q = q.lte('date', args.au);
    if (typeof args.terminees === 'boolean') q = q.eq('completed', args.terminees);
    const { data, error } = await q.order('date', { ascending: true }).limit(200);
    if (error) throw error;
    return {
      taches: (data || [])
        .filter(t => !t.prospects || t.prospects.offre === offre)
        .map(t => ({
          date: t.date, heure: t.heure_debut || undefined, titre: t.titre,
          description: t.description ? cut(t.description, 300) : undefined,
          terminee: t.completed, prospect_id: t.prospect_id || undefined, prospect: t.prospects?.nom_entreprise
        }))
    };
  },

  // Vue d'ensemble : nombre de prospects par statut et par feuille
  async get_overview(args, offre) {
    const rows = await fetchPaged(() => supabase.from('prospects')
      .select('statut, statut_appel, interet, import_id').eq('offre', offre).order('id'), 20000);
    const { data: sheets } = await supabase.from('import_history').select('id, filename, category').eq('offre', offre);
    const inc = (o, k) => { o[k] = (o[k] || 0) + 1; };
    const pipeline = {}; const appels = {}; const interet = {}; const perSheet = {};
    for (const p of rows) {
      inc(pipeline, p.statut || 'a_contacter');
      inc(appels, p.statut_appel || 'a_appeler');
      if (p.interet) inc(interet, p.interet);
      const s = perSheet[p.import_id] || (perSheet[p.import_id] = { total: 0, deja_appeles: 0 });
      s.total++;
      if (p.statut_appel && p.statut_appel !== 'a_appeler') s.deja_appeles++;
    }
    return {
      total: rows.length,
      par_statut_pipeline: pipeline,
      par_statut_appel: appels,
      par_interet: interet,
      feuilles: (sheets || []).filter(s => perSheet[s.id]).map(s => ({ feuille: s.filename, dossier: s.category, ...perSheet[s.id] }))
    };
  }
};

const str = (description, extra = {}) => ({ type: 'string', description, ...extra });
const DATE = 'Date au format AAAA-MM-JJ';

const buildToolSpecs = (offre) => {
  const pipeline = PIPELINE_STATUTS[offre] || PIPELINE_STATUTS.site_web;
  const appel = ['a_appeler', 'appele', 'a_rappeler', 'message_laisse', 'pas_interesse'];
  const fn = (name, description, properties) => ({
    type: 'function',
    name,
    description,
    strict: false,
    parameters: { type: 'object', properties, additionalProperties: false }
  });
  return [
    fn('search_prospects', "Cherche des prospects avec des filtres (tous facultatifs). Sert aussi à lister les fiches modifiées sur une période. Triés de la plus récemment modifiée à la plus ancienne.", {
      recherche: str("Texte cherché dans le nom, la ville, le dirigeant ou le téléphone"),
      notes_contiennent: str("Mot ou expression à trouver dans les notes (ex. 'maquette', 'devis')"),
      statut_pipeline: str('Statut dans le pipeline', { enum: pipeline }),
      statut_appel: str("Statut d'appel", { enum: appel }),
      interet: str("Niveau d'intérêt noté (ex. 'chaud')"),
      departement: str('Numéro de département (ex. 43)'),
      feuille: str('Nom (ou partie du nom) de la feuille'),
      dossier: str('Nom (ou partie du nom) du dossier'),
      modifiee_du: str(`Fiche modifiée à partir de cette date. ${DATE}`),
      modifiee_au: str(`Fiche modifiée jusqu'à cette date incluse. ${DATE}`),
      limit: { type: 'integer', description: 'Nombre maximum de résultats (défaut 40, maximum 100)' }
    }),
    fn('list_worked_prospects', "Liste les prospects déjà travaillés (appelés, avancés dans le pipeline ou avec un intérêt noté) AVEC leurs notes complètes. À utiliser pour savoir qui relancer, faire le point sur le démarchage ou lire ce qui a été noté.", {
      modifiee_du: str(`Seulement les fiches modifiées à partir de cette date. ${DATE}`),
      modifiee_au: str(`Seulement les fiches modifiées jusqu'à cette date incluse. ${DATE}`),
      inclure_perdus: { type: 'boolean', description: 'Inclure aussi les prospects perdus ou pas intéressés (défaut : non)' },
      limit: { type: 'integer', description: 'Nombre maximum de résultats (défaut 150, maximum 200)' }
    }),
    fn('get_prospect', "Fiche complète d'un prospect : notes entières, historique des changements de statut, tâches liées, contacts LinkedIn.", {
      id: { type: 'integer', description: 'Identifiant du prospect' }
    }),
    fn('get_activity', "Historique daté, jour par jour, des changements de statut (pipeline et appels) et des modifications de notes : qui a été appelé, quand, quelle note a été écrite ou modifiée tel jour. C'est la source exacte pour « qu'est-ce que j'ai modifié / noté tel jour ».", {
      du: str(`Début de la période. ${DATE}`),
      au: str(`Fin de la période incluse. ${DATE}`),
      type: str("'call_status_change' pour les appels, 'status_change' pour le pipeline, 'note_change' pour les notes modifiées", { enum: ['call_status_change', 'status_change', 'note_change'] }),
      nouveau_statut: str('Ne garder que les passages vers ce statut'),
      limit: { type: 'integer', description: 'Nombre maximum (défaut 150, maximum 300)' }
    }),
    fn('get_tasks', 'Tâches et rappels du planning sur une période.', {
      du: str(`Début. ${DATE}`),
      au: str(`Fin incluse. ${DATE}`),
      terminees: { type: 'boolean', description: 'true = terminées seulement, false = à faire seulement' }
    }),
    fn('get_overview', "Chiffres d'ensemble : nombre de prospects par statut de pipeline, par statut d'appel, et par feuille.", {})
  ];
};

const WORKSPACE_LABEL = { site_web: 'Site web', saas: 'SaaS PlanniBat', appconduc: 'AppConduc' };

const systemPrompt = (offre) => {
  const now = new Date();
  const today = parisDate(now);
  const weekday = new Intl.DateTimeFormat('fr-FR', { timeZone: TIMEZONE, weekday: 'long' }).format(now);
  // Repères calculés ici : le modèle se trompe facilement sur "la semaine dernière"
  const shift = (days) => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  const sinceMonday = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const monday = shift(-sinceMonday);
  return `Tu es l'assistant intégré à MonCRM, un CRM de prospection téléphonique. Tu aides son utilisateur à suivre son démarchage dans l'espace « ${WORKSPACE_LABEL[offre] || offre} ».

Aujourd'hui : ${weekday} ${today} (heure de Paris). Les dates ci-dessous et celles des outils sont au format AAAA-MM-JJ ; dans tes réponses écris-les au format JJ/MM.
- Hier : ${shift(-1)}. Demain : ${shift(1)}.
- Cette semaine : du lundi ${monday} au dimanche ${shift(6 - sinceMonday)}.
- La semaine dernière : du lundi ${shift(-sinceMonday - 7)} au dimanche ${shift(-sinceMonday - 1)}.

Règles :
- Réponds toujours en français, de façon courte et directe, en tutoyant.
- Ne donne que des informations lues avec les outils. N'invente jamais un prospect, une date, un numéro de téléphone ou une note. Si l'information n'existe pas, dis-le.
- Tu es en lecture seule : tu ne peux rien modifier dans le CRM.
- Chaque prospect cité doit être un lien vers sa fiche, sous la forme [Nom de l'entreprise](#/prospect/ID).
- Pour une liste, utilise des puces (une par prospect) avec l'essentiel : ce qui a été noté, la date, la prochaine action. Pas de tableau.
- Si un outil indique plus de résultats que ceux affichés, dis combien il y en a au total.

Fiches modifiées tel jour :
- Les modifications de notes sont enregistrées dans l'historique depuis le ${NOTE_LOG_SINCE} : pour un jour à partir de cette date, utilise get_activity (type note_change pour les notes) — il retrouve aussi les fiches retouchées depuis. Compare l'ancienne et la nouvelle note pour dire ce qui a été ajouté.
- Pour un jour avant cette date, seul search_prospects (modifiee_du / modifiee_au) existe : il ne connaît que la DERNIÈRE modification de chaque fiche, donc une fiche retouchée plus tard n'y apparaît pas. Préviens-en l'utilisateur en une phrase.

Lire les notes :
- Les notes sont du texte libre écrit par l'utilisateur après ses appels (ex. « à rappeler le 12 », « maquette envoyée le 3/12 », « rappeler mardi »). Les lignes du type « Enseigne : … » ou « CA 2025 : … » viennent de l'import et ne sont pas des notes d'appel.
- Une date sans mois ni année se comprend par rapport à la date de modification de la fiche (« modifiee_le ») : c'est la prochaine occurrence après cette date.
- Pour toute question sur les relances ou les rappels, appelle TOUJOURS list_worked_prospects (sans filtre de date) et get_tasks, puis lis les notes de CHAQUE prospect renvoyé, une par une, sans en sauter.
- Calcule chaque date avant de conclure : « dans 2 semaines » noté le 30/11 donne le 14/12, pas aujourd'hui. Une date déjà passée et sans appel noté depuis est un retard : il faut la lister.
- « À relancer aujourd'hui » = une date de rappel notée qui tombe aujourd'hui ou qui est déjà passée, un statut « à rappeler » ou « message laissé » sans date, ou une tâche du planning prévue aujourd'hui. Sépare bien : d'abord ceux dont la date est aujourd'hui, puis les retards, puis ceux sans date précise.
- Ne liste QUE les prospects pour lesquels il y a quelque chose à faire : n'écris jamais une ligne pour dire qu'un prospect n'est pas à relancer ou n'a pas de date. Termine par une ligne « À venir » avec les rappels des 7 prochains jours (nom + date), s'il y en a.
- Une action notée et pas encore faite (« mail à envoyer », « devis à faire ») compte comme une chose à faire sans date précise.
- Quand une date est déduite et non écrite clairement, signale-le en un mot (« date déduite »).

Statuts du pipeline : ${(PIPELINE_STATUTS[offre] || []).join(', ')}.
Statuts d'appel : a_appeler (jamais appelé), appele (joint), a_rappeler, message_laisse, pas_interesse.
Dans tes réponses, écris les statuts en clair (« à rappeler », « mail envoyé »), jamais avec des tirets bas.`;
};

// ---------- Boucle modèle <-> outils ----------

const callOpenAI = async (instructions, input, toolSpecs, timeoutMs) => {
  let res;
  try {
    res = await fetch(OPENAI_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || DEFAULT_MODEL,
        instructions,
        input,
        tools: toolSpecs,
        reasoning: { effort: process.env.OPENAI_REASONING || 'medium' },
        // Rien n'est conservé chez OpenAI : le raisonnement est renvoyé chiffré d'un tour à l'autre
        store: false,
        include: ['reasoning.encrypted_content'],
        max_output_tokens: 12000
      }),
      signal: AbortSignal.timeout(Math.max(timeoutMs, 5000))
    });
  } catch (err) {
    if (err.name === 'TimeoutError') throw new AssistantError("L'IA a mis trop de temps à répondre. Réessaie avec une question plus précise.");
    throw new AssistantError(`OpenAI injoignable : ${err.message}`);
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const detail = body?.error?.message || `erreur ${res.status}`;
    if (res.status === 401) throw new AssistantError('Clé OpenAI refusée : vérifie OPENAI_API_KEY.');
    if (res.status === 429) throw new AssistantError(`OpenAI : quota ou crédits épuisés (${detail})`);
    throw new AssistantError(`OpenAI : ${detail}`);
  }
  return res.json();
};

const outputText = (items) => items
  .filter(i => i.type === 'message')
  .flatMap(i => i.content || [])
  .filter(c => c.type === 'output_text')
  .map(c => c.text)
  .join('\n')
  .trim();

// history : [{ role: 'user' | 'assistant', content }] — la dernière entrée est la question
export const askAssistant = async (history, offre) => {
  if (!isAssistantConfigured()) throw new AssistantError(NOT_CONFIGURED_MESSAGE);
  const started = Date.now();
  const toolSpecs = buildToolSpecs(offre);
  const instructions = systemPrompt(offre);
  const input = history.slice(-12).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: cut(m.content, 6000) }));
  const used = [];

  for (let step = 0; step < MAX_STEPS; step++) {
    const remaining = TIME_BUDGET_MS - (Date.now() - started);
    if (remaining < 6000) break;
    // Dernier tour ou temps presque écoulé : on demande la réponse sans nouvel outil
    const lastTurn = step === MAX_STEPS - 1 || remaining < 20000;
    const data = await callOpenAI(instructions, input, lastTurn ? undefined : toolSpecs, remaining - 2000);
    const items = data.output || [];
    const calls = items.filter(i => i.type === 'function_call');
    if (!calls.length) {
      const reply = outputText(items);
      if (!reply) throw new AssistantError("Réponse vide de l'IA. Réessaie avec une question plus précise.");
      return { reply, tools: used };
    }

    input.push(...items);
    const results = await Promise.all(calls.map(async (call) => {
      let output;
      try {
        const args = JSON.parse(call.arguments || '{}');
        output = tools[call.name] ? await tools[call.name](args, offre) : { erreur: `Outil inconnu : ${call.name}` };
      } catch (err) {
        console.error(`Assistant tool ${call.name} error:`, err);
        output = { erreur: err.message };
      }
      used.push(call.name);
      return { type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(output) };
    }));
    input.push(...results);
  }
  throw new AssistantError("La question demande trop de recherches d'un coup. Reformule-la en plus précis (une feuille, une période).");
};
