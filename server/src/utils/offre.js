// Gestion des espaces de travail : 'site_web' (vente de sites), 'saas' (PlanniBat)
// et 'appconduc' (logiciel B2B : charpente métallique). Les espaces autres que
// 'site_web' fonctionnent comme le SaaS (pipeline, note A/B/C, import SIREN...).

export const OFFRES = ['site_web', 'saas', 'appconduc'];

// Espace de vente de logiciel (tout sauf la vente de sites web)
export const isSaasLike = (offre) => offre !== 'site_web';
export const DEFAULT_OFFRE = 'site_web';

// L'espace actif est envoyé par le frontend dans l'en-tête X-Offre
export const getOffre = (req) => {
  const value = String(req.headers['x-offre'] || req.query?.offre || req.body?.offre || '').trim();
  return OFFRES.includes(value) ? value : DEFAULT_OFFRE;
};

// Colonnes du pipeline par espace (ordre d'affichage)
export const PIPELINE_STATUTS = {
  site_web: [
    'a_contacter',
    'sms_envoye',
    'maquette_demandee',
    'maquette_envoyee',
    'a_relancer',
    'interese',
    'pas_de_budget',
    'client_signe'
  ],
  saas: [
    'a_contacter',
    'visite_ou_contact_tente',
    'echange_qualifie',
    'demo_faite',
    'essai_actif',
    'abonne',
    'perdu'
  ]
};
// AppConduc : pipeline propre (appel puis mail avant l'échange qualifié, pas d'essai)
PIPELINE_STATUTS.appconduc = [
  'a_contacter',
  'appele',
  'a_rappeler',
  'mail_envoye',
  'echange_qualifie',
  'demo_faite',
  'abonne',
  'perdu'
];

// Anciens statuts AppConduc (avant son pipeline propre) -> colonne équivalente
export const LEGACY_STATUTS = {
  appconduc: { visite_ou_contact_tente: 'appele', essai_actif: 'demo_faite' }
};

// Statuts d'appel qui veulent dire "la personne a été appelée"
export const CALLED_STATUTS_APPEL = ['appele', 'a_rappeler', 'message_laisse', 'pas_interesse'];

// AppConduc : colonne du pipeline atteinte selon le statut d'appel noté
export const APPCONDUC_STATUT_FROM_APPEL = {
  appele: 'appele',
  message_laisse: 'appele',
  pas_interesse: 'appele',
  a_rappeler: 'a_rappeler'
};

// Statut qui compte comme "premier contact" par espace
export const CONTACT_STATUT = {
  saas: 'visite_ou_contact_tente',
  appconduc: 'appele'
};

// Statuts comptés jour par jour dans le "Bilan de jour"
export const TRACKED_STATUTS = {
  site_web: ['sms_envoye', 'maquette_demandee', 'maquette_envoyee', 'client_signe'],
  saas: ['visite_ou_contact_tente', 'echange_qualifie', 'demo_faite', 'essai_actif', 'abonne', 'perdu']
};
TRACKED_STATUTS.appconduc = ['appele', 'a_rappeler', 'mail_envoye', 'echange_qualifie', 'demo_faite', 'abonne', 'perdu'];

// Statut "client gagné" par espace
export const SIGNED_STATUT = {
  site_web: 'client_signe',
  saas: 'abonne',
  appconduc: 'abonne'
};

export const DEFAULT_CATEGORY = {
  site_web: 'Serrurier',
  saas: 'BTP',
  appconduc: 'Charpente métallique'
};
