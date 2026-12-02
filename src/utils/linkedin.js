// Postes à appeler en priorité (décideurs et utilisateurs d'un outil de chantier)
const KEY_ROLE = /g[ée]rant|dirigeant|pr[ée]sident|directeur|direction|pdg|\bceo\b|fondateur|associ[ée]|conducteur de travaux|bureau d.?[ée]tudes|charg[ée] d.?affaires|responsable|chef d.?entreprise|owner/i;

export const isKeyRole = (poste) => KEY_ROLE.test(poste || '');

// Requête X-ray, pour vérifier à la main sur Google (gratuit)
export const xrayGoogleUrl = (nom) =>
  `https://www.google.com/search?q=${encodeURIComponent(`site:linkedin.com/in "${nom}"`)}`;
