import { useState, useEffect } from 'react';
import { getCurrentOffre } from '../lib/workspace';

// useState mémorisé le temps de la session de l'onglet (sessionStorage), par espace de travail.
// Sert à retrouver la feuille / le dossier / les filtres quand on revient sur une page
// (ex. Base de données -> fiche prospect -> retour).
export default function usePersistentState(key, initialValue) {
  const storageKey = `moncrm:${getCurrentOffre()}:${key}`;

  const [value, setValue] = useState(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved !== null) {
        const parsed = JSON.parse(saved);
        // Objet de filtres : on complète avec les clés ajoutées depuis la sauvegarde
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          && initialValue && typeof initialValue === 'object') {
          return { ...initialValue, ...parsed };
        }
        return parsed;
      }
    } catch {
      // stockage indisponible ou valeur illisible : valeur par défaut
    }
    return initialValue;
  });

  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(value));
    } catch {
      // stockage plein ou désactivé : la page fonctionne quand même
    }
  }, [storageKey, value]);

  return [value, setValue];
}
