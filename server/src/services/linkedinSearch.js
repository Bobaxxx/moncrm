// Recherche des salariés d'une entreprise sur LinkedIn via une recherche Google "X-ray" :
//   site:linkedin.com/in "NOM ENTREPRISE"
// Les résultats Google sont obtenus par l'API Serper.dev (clé SERPER_API_KEY) : interroger
// Google directement depuis le serveur serait bloqué par des CAPTCHA.
// Le titre d'un résultat a la forme "Prénom Nom - Poste - Entreprise | LinkedIn".

const SERPER_URL = 'https://google.serper.dev/search';

export class LinkedinFatalError extends Error {}

export const isLinkedinConfigured = () => !!process.env.SERPER_API_KEY;

export const NOT_CONFIGURED_MESSAGE =
  "Recherche LinkedIn non configurée : ajoutez la variable SERPER_API_KEY (clé Serper.dev) dans Vercel et dans server/.env.";

// Minuscules, sans accents ni ponctuation
const normalize = (s) => String(s || '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

// Formes juridiques et mots génériques retirés du nom pour la recherche
const LEGAL_WORDS = new Set([
  'sas', 'sasu', 'sarl', 'eurl', 'sa', 'snc', 'sci', 'scop', 'ets', 'etablissements', 'etablissement',
  'societe', 'ste', 'cie', 'et', 'fils', 'freres'
]);

const LEADING_ARTICLES = new Set(['de', 'des', 'du', 'la', 'le', 'les', 'l', 'd']);

// Mots de métier : un nom qui n'est fait que de ces mots est trop générique pour une recherche seule
const GENERIC_WORDS = new Set([
  'construction', 'constructions', 'metallique', 'metalliques', 'metallerie', 'charpente', 'charpentes',
  'chaudronnerie', 'industrie', 'industries', 'industriel', 'industrielle', 'atelier', 'ateliers',
  'serrurerie', 'tuyauterie', 'mecanique', 'soudure', 'batiment', 'travaux', 'france', 'groupe',
  'concept', 'metal', 'acier', 'structure', 'structures', 'services', 'et', 'de', 'des', 'du', 'la', 'le', 'les'
]);

// Nom "cœur" de l'entreprise : "ULTRALU SAS" -> "ULTRALU", "S.A.S BLONDEAU" -> "BLONDEAU".
// Les mots juridiques ne sont retirés qu'au début et à la fin ("TURGIS ET GAILLARD" reste entier).
export const companyCore = (name) => {
  const raw = String(name || '').replace(/\bS\.?\s?A\.?\s?S\.?U?\b|\bS\.?A\.?R\.?L\.?\b|\bE\.?U\.?R\.?L\.?\b/gi, ' ');
  const words = raw.split(/\s+/).filter(Boolean);
  let start = 0;
  let end = words.length;
  const strip = (w) => LEGAL_WORDS.has(normalize(w)) || LEADING_ARTICLES.has(normalize(w));
  while (start < end && strip(words[start])) start++;
  while (end > start && LEGAL_WORDS.has(normalize(words[end - 1]))) end--;
  const kept = words.slice(start, end);
  return (kept.length ? kept : words).join(' ').replace(/\s+/g, ' ').trim();
};

const isAmbiguous = (core) => {
  const words = normalize(core).split(' ').filter(Boolean);
  return words.join('').length < 4 || words.every(w => GENERIC_WORDS.has(w));
};

export const buildQuery = (prospect) => {
  const core = companyCore(prospect.nom_entreprise);
  // Nom très court ("3L") ou générique ("CONSTRUCTIONS METALLIQUES") : on ajoute la ville
  const extra = isAmbiguous(core) && prospect.ville ? ` ${prospect.ville}` : '';
  return `site:linkedin.com/in "${core.replace(/"/g, '')}"${extra}`;
};

// URL de profil canonique : https://www.linkedin.com/in/slug
const canonicalProfileUrl = (link) => {
  const m = String(link || '').match(/linkedin\.com\/in\/([^/?#]+)/i);
  if (!m) return null;
  return `https://www.linkedin.com/in/${decodeURIComponent(m[1]).toLowerCase()}`;
};

// Retire les "..." de fin (titres et extraits tronqués par Google)
const stripEllipsis = (s) => String(s || '').replace(/\s*(\.\.\.|…)\s*$/, '').trim();

// "Comptable chez Constructions ..." -> "Comptable"
const cleanPoste = (p) => {
  const s = stripEllipsis(p).replace(/\s+(chez|at|@)\s+.*$/i, '').trim();
  return s.length >= 2 ? s : null;
};

// "Jean Dupont - Conducteur de travaux - ULTRALU | LinkedIn" -> { nom, poste }
export const parseTitle = (title, core) => {
  const clean = stripEllipsis(String(title || '')
    .replace(/\s*[|·]\s*LinkedIn.*$/i, '')
    .replace(/\s*-\s*LinkedIn\s*$/i, ''));
  const parts = clean.split(/\s+[-–—]\s+/).map(p => p.trim()).filter(Boolean);
  const nom = parts[0] || '';
  const coreNorm = normalize(core);
  // Partie qui n'est que le nom de l'entreprise, éventuellement tronqué ("Constructions Métalliques ...")
  const isCompany = (p) => {
    const n = normalize(stripEllipsis(p));
    return !!n && (n.includes(coreNorm) || coreNorm.startsWith(n) || coreNorm.includes(n));
  };
  let poste = null;
  if (parts.length >= 3) poste = parts[1];
  else if (parts.length === 2 && !isCompany(parts[1])) poste = parts[1];
  return { nom, poste: poste && !isCompany(poste) ? cleanPoste(poste) : null };
};

// Poste lu dans l'extrait quand le titre n'en donne pas : "Responsable Bureau Études chez X"
// ou "Bourgogne-Franche-Comté, France · Ouvrier · X"
export const posteFromSnippet = (snippet, core) => {
  const s = String(snippet || '');
  const coreNorm = normalize(core);
  // 1) "Lieu · Poste · Entreprise ..." : le morceau juste avant celui qui commence par l'entreprise
  const parts = s.split(/\s*·\s*/);
  const idx = parts.findIndex(p => normalize(p).startsWith(coreNorm) || (normalize(p) && coreNorm.startsWith(normalize(stripEllipsis(p)))));
  if (idx >= 2) { // le 1er morceau est le lieu
    const candidate = parts[idx - 1];
    // Écarte les lieux ("Dijon et périphérie", "..., France")
    if (!/france|frankreich|p[ée]riph[ée]rie|r[ée]gion|\d|,/i.test(candidate)) return cleanPoste(candidate);
  }
  // 2) "Poste chez Entreprise" : on retire le nom de l'entreprise qui précède parfois le poste
  const chez = s.match(/(?:^|[·.\n]\s*)([^·.\n]{2,120}?)\s+chez\s+/i);
  if (chez) {
    const words = chez[1].trim().split(/\s+/);
    const coreLen = core.split(/\s+/).length;
    const startsWithCore = normalize(words.slice(0, coreLen).join(' ')) === coreNorm;
    const poste = (startsWithCore ? words.slice(coreLen) : words).join(' ');
    return poste.length <= 70 ? cleanPoste(poste) : null;
  }
  return null;
};

// Le résultat parle bien de l'entreprise : tous les mots distinctifs du nom apparaissent
// dans le titre ou l'extrait (Google tronque souvent le nom, d'où la recherche mot à mot)
const mentionsCompany = (haystack, core) => {
  const words = normalize(core).split(' ').filter(w => w.length >= 2);
  const hay = ` ${haystack} `;
  return words.every(w => hay.includes(` ${w} `));
};

const searchSerper = async (q) => {
  let res;
  try {
    res = await fetch(SERPER_URL, {
      method: 'POST',
      headers: { 'X-API-KEY': process.env.SERPER_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ q, gl: 'fr', hl: 'fr', num: 10 })
    });
  } catch (err) {
    throw new Error(`Serper injoignable : ${err.message}`);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    if ([400, 401, 403, 429].includes(res.status)) {
      // Clé invalide, crédits épuisés ou trop de requêtes : inutile de continuer
      throw new LinkedinFatalError(`Serper a refusé la recherche (${res.status}) : ${body.slice(0, 200) || 'clé invalide ou crédits épuisés'}`);
    }
    throw new Error(`Serper : erreur ${res.status}`);
  }
  return res.json();
};

// Recherche les profils liés à une entreprise. Ne garde que les résultats qui mentionnent
// réellement l'entreprise (titre ou extrait), pour écarter les homonymes.
export const findCompanyContacts = async (prospect) => {
  const core = companyCore(prospect.nom_entreprise);
  const query = buildQuery(prospect);
  const data = await searchSerper(query);

  const seen = new Set();
  const contacts = [];
  for (const r of data.organic || []) {
    const url = canonicalProfileUrl(r.link);
    if (!url || seen.has(url)) continue;
    if (!mentionsCompany(normalize(`${r.title} ${r.snippet}`), core)) continue;
    const parsed = parseTitle(r.title, core);
    const nom = parsed.nom;
    const poste = parsed.poste || posteFromSnippet(r.snippet, core);
    if (!nom || /linkedin/i.test(nom)) continue;
    seen.add(url);
    contacts.push({
      nom: nom.slice(0, 120),
      poste: poste ? poste.slice(0, 200) : null,
      linkedin_url: url,
      extrait: r.snippet ? String(r.snippet).slice(0, 400) : null
    });
  }
  return { query, contacts };
};
