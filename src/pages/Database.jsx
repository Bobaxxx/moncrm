import { useState, useEffect, useCallback, useRef } from 'react';
import { 
  Search, 
  Layers, 
  Database as DbIcon,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2, 
  Settings2,
  GripHorizontal,
  Smartphone,
  Download,
  PhoneCall
} from 'lucide-react';
import { 
  getProspects, 
  updateProspect, 
  deleteProspect, 
  getImportHistory,
  getImportCounts,
  deleteImport,
  updateImportOrder,
  bulkUpdateProspects,
  updateImportStatus,
  getFolders,
  createFolder,
  deleteFolder,
  getPendingEnrichmentCount,
  enrichProspectPhone
} from '../services/api';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';

// Le filtre AppConduc cherche dans toute la base : on ignore alors le dossier / la feuille ouverts
const queryFilters = (filters) => (filters.appconduc === 'true'
  ? { ...filters, category: '', import_id: '' }
  : filters);
import ProspectTable, { CLASSEMENTS } from '../components/database/ProspectTable';
import { INTERETS } from '../utils/constants';
import SheetManager from '../components/database/SheetManager';
import EnrichmentProgress from '../components/enrichment/EnrichmentProgress';
import useEnrichmentJob from '../hooks/useEnrichmentJob';
import usePersistentState from '../hooks/usePersistentState';
import { useStatuts } from '../contexts/useWorkspace';

export default function Database() {
  const { STATUT_LABELS, isSaas, DEFAULT_CATEGORY } = useStatuts();
  const [prospects, setProspects] = useState([]);
  const reloadRef = useRef(null);
  const enrichment = useEnrichmentJob({ onFinish: () => reloadRef.current?.() });
  const [imports, setImports] = useState([]);
  const [folders, setFolders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showManager, setShowManager] = useState(false);
  // Nombre réel de prospects par feuille (et non le nombre de lignes au moment de l'import)
  const [sheetCounts, setSheetCounts] = useState({});
  const loadSheetCounts = useCallback(async () => {
    try {
      const res = await getImportCounts();
      setSheetCounts(res.data || {});
    } catch (err) {
      console.error('Error loading sheet counts:', err);
    }
  }, []);
  // Feuille, dossier et filtres gardés quand on revient sur la page (ex. après une fiche prospect)
  const [filters, setFilters] = usePersistentState('database:filters', {
    search: '',
    statut: '',
    import_id: '',
    category: '',
    classement: '',
    appconduc: '',
    statut_appel: '',
    interet: '',
    effectif: '',
  });

  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const scrollRef = useRef(null);
  const [scrollPercent, setScrollPercent] = useState(0);
  const [hasOverflow, setHasOverflow] = useState(false);
  const [activeCategory, setActiveCategory] = usePersistentState('database:category', null);

  const checkOverflow = useCallback(() => {
    if (scrollRef.current) {
      const { scrollWidth, clientWidth } = scrollRef.current;
      setHasOverflow(scrollWidth > clientWidth);
    }
  }, []);
  useEffect(() => {
    checkOverflow();
    window.addEventListener('resize', checkOverflow);
    return () => window.removeEventListener('resize', checkOverflow);
  }, [checkOverflow, imports]);

  // Synchroniser le filtre category avec activeCategory.
  // Au retour sur la page, le dossier mémorisé est le même : on garde la feuille sélectionnée
  // (une feuille ouverte vide le filtre category, il ne faut pas y voir un changement de dossier).
  const mountedCategoryRef = useRef(activeCategory);
  useEffect(() => {
    if (!activeCategory) return;
    // Même dossier qu'avant (retour sur la page) : rien à changer
    if (activeCategory === mountedCategoryRef.current) return;
    mountedCategoryRef.current = activeCategory;
    setFilters(prev => {
      if (prev.category === activeCategory) return prev;
      return { ...prev, category: activeCategory, import_id: '' };
    });
  }, [activeCategory, setFilters]);

  const handleScroll = () => {
    if (scrollRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = scrollRef.current;
      const maxScroll = scrollWidth - clientWidth;
      if (maxScroll > 0) {
        setScrollPercent((scrollLeft / maxScroll) * 100);
      }
    }
  };

  const handleSliderChange = (e) => {
    const val = parseFloat(e.target.value);
    setScrollPercent(val);
    if (scrollRef.current) {
      const { scrollWidth, clientWidth } = scrollRef.current;
      const maxScroll = scrollWidth - clientWidth;
      scrollRef.current.style.scrollBehavior = 'auto';
      scrollRef.current.scrollLeft = (val / 100) * maxScroll;
      scrollRef.current.style.scrollBehavior = 'smooth';
    }
  };

  const [isReady, setIsReady] = useState(false);

  // Charger les métadonnées (dossiers, imports) une seule fois au montage
  useEffect(() => {
    const loadMetadata = async () => {
      try {
        const [importsRes, foldersRes] = await Promise.all([
          getImportHistory(),
          getFolders()
        ]);
        
        const fetchedImports = importsRes.data || [];
        const fetchedFolders = foldersRes.data || [];
        setImports(fetchedImports);
        setFolders(fetchedFolders);

        // Sélection initiale de la catégorie
        let initialCategory = activeCategory;
        if (!initialCategory) {
          if (fetchedFolders.length > 0) {
            initialCategory = fetchedFolders[0].name;
          } else if (fetchedImports.length > 0) {
            const categories = [...new Set(fetchedImports.map(i => i.category || DEFAULT_CATEGORY))];
            if (categories.length > 0) initialCategory = categories[0];
          }
        }
        
        if (initialCategory) {
          setActiveCategory(initialCategory);
          // Une feuille est ouverte (mémorisée) : elle seule filtre, comme lors du clic sur l'onglet
          setFilters(prev => (prev.import_id ? prev : { ...prev, category: initialCategory }));
        }
        setIsReady(true);
      } catch (err) {
        console.error('Error loading metadata:', err);
        setIsReady(true); // On met ready quand même pour débloquer l'affichage
      }
    };
    loadMetadata();
  }, []);

  const loadData = useCallback(async (isLoadMore = false) => {
    if (!isReady) return; // Ne pas charger tant qu'on n'est pas prêt
    
    if (isLoadMore) setLoadingMore(true);
    else setLoading(true);

    try {
      const currentPage = isLoadMore ? page + 1 : 1;
      const prospectsRes = await getProspects({ ...queryFilters(filters), page: currentPage, limit: 100 });

      const resData = prospectsRes.data;
      const newData = resData.data || [];
      
      if (isLoadMore) {
        setProspects(prev => [...prev, ...newData]);
        setPage(currentPage);
      } else {
        setProspects(newData);
        setPage(1);
      }

      setHasMore(resData.hasMore);
      if (!isLoadMore) loadSheetCounts();
    } catch (err) {
      console.error('Database load error:', err);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [filters, page, isReady, loadSheetCounts]);

  // Déclencher le chargement quand les filtres changent
  useEffect(() => {
    if (isReady) {
      loadData(false);
    }
  }, [filters, isReady]); 


  const handleUpdate = async (id, data) => {
    try {
      const allowedFields = ['nom_entreprise', 'telephone', 'adresse', 'url_site', 'departement', 'statut', 'dirigeant', 'activite', 'classement', 'effectif', 'appconduc', 'statut_appel', 'interet'];
      const filteredData = {};
      allowedFields.forEach(field => {
        if (data[field] !== undefined) filteredData[field] = data[field];
      });

      await updateProspect(id, filteredData);
      setProspects(prev => prev.map(p => p.id === id ? { ...p, ...filteredData } : p));
    } catch (err) {
      console.error('Update error detailed:', err?.response?.data || err);
      alert('Erreur lors de la mise à jour : ' + (err.response?.data?.error || 'Vérifiez les données'));
    }
  };

  const handleBulkUpdate = async (ids, data) => {
    try {
      await bulkUpdateProspects(ids, data);
      setProspects(prev => prev.map(p => ids.includes(p.id) ? { ...p, ...data } : p));
    } catch (err) {
      console.error('Bulk update error:', err);
      alert('Erreur lors de la mise à jour groupée');
      loadData();
    }
  };

  const handleBulkSmsStatus = async () => {
    const toUpdate = prospects.filter(p => {
      const cleanPhone = (p.telephone || '').replace(/[\s.-]/g, '');
      const isSmsMobile = cleanPhone.startsWith('06') || cleanPhone.startsWith('07') || cleanPhone.startsWith('+336') || cleanPhone.startsWith('+337');
      const isFacebook = p.source === 'facebook' || (p.url_site && p.url_site.toLowerCase().includes('facebook.com'));
      // On ne touche que ceux qui sont encore "À contacter" pour éviter de déplacer des prospects déjà travaillés
      return (isSmsMobile || isFacebook) && p.statut === 'a_contacter';
    });

    if (toUpdate.length === 0) {
      alert("Aucun prospect éligible trouvé (doit avoir un Facebook ou un 06/07 et ne pas déjà être en 'SMS envoyé').");
      return;
    }

    if (!confirm(`Passer ${toUpdate.length} prospects au statut 'SMS envoyé' ?`)) return;

    const ids = toUpdate.map(p => p.id);
    await handleBulkUpdate(ids, { statut: 'sms_envoye' });
  };


  // Recharge la liste à la fin d'un enrichissement en masse
  useEffect(() => { reloadRef.current = () => loadData(false); }, [loadData]);

  // Sélection courante : feuille active, sinon dossier actif
  const currentEnrichmentScope = () => (filters.import_id
    ? { import_id: filters.import_id }
    : filters.category ? { category: filters.category } : {});

  const handleBulkEnrich = async () => {
    if (enrichment.configured === false) {
      alert("L'enrichissement n'est pas configuré : ajoute TOMTOM_API_KEY (gratuit) ou GOOGLE_PLACES_API_KEY dans server/.env puis redémarre le serveur.");
      return;
    }
    const scope = currentEnrichmentScope();
    try {
      const { data } = await getPendingEnrichmentCount(scope);
      let filter = scope;
      if (data.count > 0) {
        if (!confirm(`${data.count} prospect(s) sans téléphone dans cette sélection.\nLancer la recherche automatique ?`)) return;
      } else {
        const retry = await getPendingEnrichmentCount({ ...scope, retry: true });
        if (retry.data.count === 0) {
          alert('Aucun prospect sans téléphone à rechercher dans cette sélection.');
          return;
        }
        if (!confirm(`Tous les prospects ont déjà été cherchés.\nRelancer la recherche pour les ${retry.data.count} non trouvés / incertains ?`)) return;
        filter = { ...scope, retry: true };
      }
      await enrichment.start(filter);
    } catch (err) {
      alert(err.response?.data?.error || "Impossible de lancer l'enrichissement");
    }
  };

  // Recherche immédiate pour une ligne (bouton dans le tableau)
  const handleEnrichOne = async (id) => {
    try {
      const { data } = await enrichProspectPhone(id);
      if (data.status === 'found') {
        setProspects(prev => prev.map(p => p.id === id
          ? { ...p, telephone: data.telephone, url_site: data.url_site || p.url_site, google_maps_url: data.google_maps_url || p.google_maps_url, enrichment_status: 'found' }
          : p));
      } else {
        setProspects(prev => prev.map(p => p.id === id ? { ...p, enrichment_status: data.status } : p));
      }
      return data;
    } catch (err) {
      alert(err.response?.data?.error || 'Erreur lors de la recherche du téléphone');
      return null;
    }
  };

  const handleDelete = async (id) => {
    if (!confirm('Supprimer ce prospect définitivement ?')) return;
    try {
      await deleteProspect(id);
      setProspects(prev => prev.filter(p => p.id !== id));
      loadSheetCounts();
    } catch (err) {
      console.error('Delete error:', err);
      alert('Erreur lors de la suppression');
    }
  };

  const handleDeleteSheet = async (e, id, name) => {
    e.preventDefault();
    e.stopPropagation();
    if (!confirm(`Supprimer ENTIÈREMENT la feuille "${name}" et ses prospects ? Cette action est irréversible.`)) return;
    
    try {
      await deleteImport(id);
      setFilters(prev => ({ ...prev, import_id: '' }));
      const importsRes = await getImportHistory();
      setImports(importsRes.data || []);
    } catch (err) {
      console.error('Sheet delete error:', err);
      const detail = err.response?.data?.error
        || (err.response ? `HTTP ${err.response.status}` : 'serveur injoignable (est-il lancé ?)');
      alert(`Erreur lors de la suppression de la feuille : ${detail}`);
    }
  };

  const handleFilterChange = (key, value) => {
    setFilters(prev => ({ ...prev, [key]: value.toString() }));
  };

  const onDragEnd = async (result) => {
    if (!result.destination) return;
    
    const items = Array.from(imports);
    const [reorderedItem] = items.splice(result.source.index, 1);
    items.splice(result.destination.index, 0, reorderedItem);

    setImports(items);

    try {
      await updateImportOrder(items.map(i => i.id));
    } catch (err) {
      console.error('Reorder error:', err);
    }
  };

  const handleToggleImportStatus = async (e, id, currentStatus) => {
    e.stopPropagation();
    try {
      await updateImportStatus(id, !currentStatus);
      setImports(prev => prev.map(imp => imp.id === id ? { ...imp, is_completed: !currentStatus } : imp));
    } catch (err) {
      console.error('Toggle import status error:', err);
    }
  };

  const scrollTabs = (direction) => {
    if (scrollRef.current) {
      const scrollAmount = 200;
      scrollRef.current.scrollBy({
        left: direction === 'left' ? -scrollAmount : scrollAmount,
        behavior: 'smooth'
      });
    }
  };

  const handleDownloadCsv = async () => {
    setLoading(true);
    try {
      const res = await getProspects({ ...queryFilters(filters), nopagination: true });
      const allProspects = res.data.data || [];

      if (allProspects.length === 0) {
        alert("Aucune donnée à exporter");
        return;
      }

      const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const headers = isSaas
        ? ["Entreprise", "Dirigeant", "Telephone", "Statut", "Note", "Ville", "Code postal", "Adresse", "Activite", "Code NAF", "Effectif", "SIREN", "Fiche", "Raison perte"]
        : ["Entreprise", "Telephone", "Statut", "Ville", "Adresse", "Site Web"];
      const csvRows = [
        headers.join(','),
        ...allProspects.map(p => (isSaas
          ? [p.nom_entreprise, p.dirigeant, p.telephone, STATUT_LABELS[p.statut] || p.statut, p.classement, p.ville || p.departement, p.code_postal, p.adresse, p.activite, p.code_naf, p.effectif, p.siren, p.url_fiche, p.raison_perte]
          : [p.nom_entreprise, p.telephone, STATUT_LABELS[p.statut] || p.statut, p.departement, p.adresse, p.url_site]
        ).map(cell).join(','))
      ];

      const blob = new Blob(["\ufeff" + csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement("a");
      const url = URL.createObjectURL(blob);
      link.setAttribute("href", url);
      link.setAttribute("download", `export_prospects_${isSaas ? 'saas_' : ''}${new Date().toISOString().split('T')[0]}.csv`);
      link.style.visibility = 'hidden';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error('Export error:', err);
      alert('Erreur lors de l\'export');
    } finally {
      setLoading(false);
    }
  };

  const handleAddFolder = async () => {
    const name = prompt('Nom du nouveau dossier :');
    if (!name || name.trim() === '') return;
    
    try {
      await createFolder({ name: name.trim() });
      const res = await getFolders();
      setFolders(res.data);
      setActiveCategory(name.trim());
    } catch (err) {
      console.error('Add folder error:', err);
      alert(err.response?.data?.error || 'Erreur lors de la création du dossier');
    }
  };

  const handleDeleteFolder = async (folder) => {
    if (!confirm(`Supprimer le dossier "${folder.name}" ? Les feuilles à l'intérieur ne seront pas supprimées mais ne seront plus classées.`)) return;
    try {
      await deleteFolder(folder.id);
      const res = await getFolders();
      setFolders(res.data);
      if (activeCategory === folder.name) {
        setActiveCategory(res.data[0]?.name || null);
      }
    } catch (err) {
      console.error('Delete folder error:', err);
      alert('Erreur lors de la suppression');
    }
  };

  return (
    <div className="h-[calc(100vh-120px)] flex flex-col gap-4 animate-fade-in relative">
      {/* Header & Global Filters */}
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-surface-50 flex items-center gap-2">
              <DbIcon className="w-6 h-6 text-primary-500" />
              Ma Base de Données{isSaas ? ' SaaS' : ''}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            {/* Nouveau bouton Supprimer placé ici dans le header */}
            {filters.import_id && !loading && (
              <button 
                onClick={(e) => {
                  const activeImp = imports.find(i => i.id.toString() === filters.import_id.toString());
                  if(activeImp) handleDeleteSheet(e, activeImp.id, activeImp.filename);
                }}
                className="px-3 py-1.5 bg-red-600/10 hover:bg-red-600/20 text-red-500 rounded-xl border border-red-500/20 transition-all flex items-center gap-2 text-xs font-bold mr-2"
                title="Supprimer toute cette feuille"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Supprimer la feuille
              </button>
            )}

            {!isSaas && (
              <button
                onClick={handleBulkSmsStatus}
                className="px-3 py-1.5 bg-amber-600/10 hover:bg-amber-600/20 text-amber-500 rounded-xl border border-amber-500/20 transition-all flex items-center gap-2 text-xs font-bold mr-2"
                title="Passer en 'SMS envoyé' tous ceux qui ont Facebook ou un 06/07"
              >
                <Smartphone className="w-3.5 h-3.5" />
                Auto-Statut SMS
              </button>
            )}

            {isSaas && (
              <button
                onClick={handleBulkEnrich}
                disabled={enrichment.job?.status === 'running'}
                className="px-3 py-1.5 bg-emerald-600/10 hover:bg-emerald-600/20 text-emerald-400 rounded-xl border border-emerald-500/20 transition-all flex items-center gap-2 text-xs font-bold mr-2 disabled:opacity-50 disabled:cursor-not-allowed"
                title="Rechercher automatiquement les téléphones des prospects de la sélection qui n'en ont pas"
              >
                <PhoneCall className="w-3.5 h-3.5" />
                Enrichir les téléphones manquants
              </button>
            )}

            <button 
              onClick={handleDownloadCsv}
              className="px-3 py-1.5 bg-primary-600/10 hover:bg-primary-600/20 text-primary-400 rounded-xl border border-primary-500/20 transition-all flex items-center gap-2 text-xs font-bold mr-2"
              title="Exporter les données actuelles (filtres inclus) en CSV"
            >
              <Download className="w-3.5 h-3.5" />
              Exporter
            </button>

            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-surface-500" />
              <input 
                type="text" 
                placeholder="Rechercher..." 
                value={filters.search}
                onChange={(e) => handleFilterChange('search', e.target.value)}
                className="input-field w-64 pl-10 py-1.5 text-sm"
              />
            </div>
            <select
              value={filters.statut_appel}
              onChange={(e) => handleFilterChange('statut_appel', e.target.value)}
              className="input-field py-1.5 text-sm bg-surface-900 shadow-xl"
              title="Filtrer par résultat d'appel"
            >
              <option value="">Tous les appels</option>
              <option value="a_appeler">Jamais appelé</option>
              <option value="deja_appele">Déjà appelé (tous résultats)</option>
              <option value="appele">Appelé (répondu)</option>
              <option value="a_rappeler">À rappeler</option>
              <option value="message_laisse">Message laissé</option>
              <option value="pas_interesse">Pas intéressé</option>
            </select>
            <select
              value={filters.interet}
              onChange={(e) => handleFilterChange('interet', e.target.value)}
              className="input-field py-1.5 text-sm bg-surface-900 shadow-xl"
              title="Filtrer par niveau d'intérêt"
            >
              <option value="">Tout intérêt</option>
              {Object.entries(INTERETS).map(([val, it]) => (
                <option key={val} value={val}>{it.emoji} {it.label}</option>
              ))}
              <option value="none">Pas encore qualifié</option>
            </select>
            {isSaas && (
              <select
                value={filters.effectif}
                onChange={(e) => handleFilterChange('effectif', e.target.value)}
                className="input-field py-1.5 text-sm bg-surface-900 shadow-xl"
                title="Filtrer par nombre de salariés (tranche officielle INSEE)"
              >
                <option value="">Tous effectifs</option>
                <option value="10">10 à 19 salariés</option>
                <option value="20">20 à 49 salariés</option>
                <option value="50">50 à 99 salariés</option>
                <option value="100plus">100 salariés et +</option>
                <option value="none">Effectif inconnu</option>
              </select>
            )}
            <select 
              value={filters.statut} 
              onChange={(e) => handleFilterChange('statut', e.target.value)}
              className="input-field py-1.5 text-sm bg-surface-900 shadow-xl"
            >
              <option value="">Tous les statuts</option>
              {Object.entries(STATUT_LABELS).map(([val, label]) => (
                <option key={val} value={val}>{label}</option>
              ))}
            </select>
            {isSaas && (
              <select
                value={filters.classement}
                onChange={(e) => handleFilterChange('classement', e.target.value)}
                className="input-field py-1.5 text-sm bg-surface-900 shadow-xl"
              >
                <option value="">Toutes les notes</option>
                {Object.entries(CLASSEMENTS).map(([val, { label }]) => (
                  <option key={val} value={val}>{label}</option>
                ))}
                <option value="none">Pas encore noté</option>
              </select>
            )}
            <button
              type="button"
              onClick={() => handleFilterChange('appconduc', filters.appconduc === 'true' ? '' : 'true')}
              title="Afficher tous les prospects marqués AppConduc (tous dossiers et feuilles confondus)"
              className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-2 transition-all
                ${filters.appconduc === 'true'
                  ? 'bg-violet-500/20 text-violet-200 border-violet-500/50 shadow-lg shadow-violet-500/10'
                  : 'bg-violet-600/10 text-violet-400 border-violet-500/20 hover:bg-violet-600/20'}`}
            >
              <input type="checkbox" readOnly checked={filters.appconduc === 'true'} className="accent-violet-500 pointer-events-none" tabIndex={-1} />
              AppConduc seulement
            </button>
          </div>
        </div>
      </div>

      {isSaas && (
        <EnrichmentProgress
          job={enrichment.job}
          onCancel={enrichment.cancel}
          onDismiss={enrichment.dismiss}
        />
      )}

      {/* Main Table Area */}
      <div className="flex-1 min-h-0 bg-surface-900/20 border border-surface-800/40 rounded-xl overflow-hidden flex flex-col">
        <div className="flex-1 overflow-auto bg-surface-950/40 relative no-scrollbar">
          {loading ? (
            <div className="h-full flex items-center justify-center">
              <div className="w-8 h-8 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : (
            <>
              <ProspectTable 
                prospects={prospects} 
                onUpdate={handleUpdate} 
                onBulkUpdate={handleBulkUpdate}
                onDelete={handleDelete}
                onEnrichPhone={isSaas ? handleEnrichOne : undefined}
              />
              
              {hasMore && (
                <div className="p-8 flex justify-center">
                  <button 
                    onClick={() => loadData(true)}
                    disabled={loadingMore}
                    className="px-8 py-3 bg-surface-900 border border-surface-800 rounded-2xl text-primary-400 font-bold text-xs uppercase tracking-widest hover:bg-surface-800 transition-all disabled:opacity-50 flex items-center gap-3 shadow-xl"
                  >
                    {loadingMore ? (
                      <>
                        <div className="w-4 h-4 border-2 border-primary-500 border-t-transparent rounded-full animate-spin" />
                        Chargement...
                      </>
                    ) : (
                      <>
                        <Plus className="w-4 h-4" />
                        Charger plus de prospects
                      </>
                    )}
                  </button>
                </div>
              )}
              
              {!hasMore && prospects.length > 0 && (
                <div className="p-8 text-center text-[10px] text-surface-600 uppercase font-bold tracking-widest opacity-50">
                  Fin de la liste — {prospects.length} prospects affichés
                </div>
              )}
            </>
          )}
        </div>

        {/* Sheets Tab Bar */}
        <div className="bg-surface-950 border-t border-surface-800/60 h-10 flex items-center px-1">
          <div className="flex items-center gap-1 border-r border-surface-800 px-2 mr-2">
            <button 
              onClick={() => setShowManager(true)}
              className="p-1.5 hover:bg-surface-800 rounded-lg transition-colors text-primary-400"
              title="Gérer les feuilles"
            >
              <Settings2 className="w-4 h-4" />
            </button>
            <div className="w-[1px] h-4 bg-surface-800 mx-1" />
            <button onClick={() => scrollTabs('left')} className="p-1 hover:bg-surface-800 rounded transition-colors text-surface-500">
              <ChevronLeft className="w-4 h-4" />
            </button>
            
            {hasOverflow && (
              <div className="w-32 mx-2 flex items-center group">
                <input 
                  type="range" 
                  min="0" 
                  max="100" 
                  step="0.1"
                  value={scrollPercent}
                  onChange={handleSliderChange}
                  className="w-full h-1.5 bg-surface-800 rounded-lg appearance-none cursor-pointer accent-primary-500 hover:accent-primary-400 transition-all opacity-40 group-hover:opacity-100"
                  title="Défilement rapide"
                />
              </div>
            )}

            <button onClick={() => scrollTabs('right')} className="p-1 hover:bg-surface-800 rounded transition-colors text-surface-500">
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Filtre par Dossier/Catégorie */}
          <div className="flex items-center gap-1 border-r border-surface-800 px-2 mr-2 overflow-x-auto no-scrollbar max-w-[400px]">
            {folders.map(folder => (
              <div key={folder.id} className="relative group/folder">
                <button
                  onClick={() => setActiveCategory(folder.name)}
                  className={`px-3 py-1 rounded-lg text-[10px] font-bold uppercase transition-all whitespace-nowrap flex items-center gap-1.5
                    ${activeCategory === folder.name 
                      ? 'bg-primary-500/20 text-primary-400 border border-primary-500/30' 
                      : 'bg-surface-800/40 text-surface-500 hover:text-surface-300 border border-transparent'
                    }`}
                >
                  <Layers className="w-3 h-3" />
                  {folder.name}
                </button>
                {activeCategory === folder.name && folder.name !== DEFAULT_CATEGORY && (
                  <button 
                    onClick={(e) => { e.stopPropagation(); handleDeleteFolder(folder); }}
                    className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover/folder:opacity-100 transition-opacity"
                    title="Supprimer ce dossier"
                  >
                    <Trash2 className="w-2 h-2" />
                  </button>
                )}
              </div>
            ))}
            <button 
              onClick={handleAddFolder}
              className="p-1 px-2 rounded-lg bg-surface-800/20 border border-dashed border-surface-700 text-surface-500 hover:text-primary-400 hover:border-primary-500/30 transition-all"
              title="Ajouter un dossier"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>

          <div 
            ref={scrollRef}
            onScroll={handleScroll}
            onWheel={(e) => {
              if (scrollRef.current) {
                // On retire temporairement le smooth pour la molette
                scrollRef.current.style.scrollBehavior = 'auto';
                scrollRef.current.scrollLeft += e.deltaY;
                scrollRef.current.style.scrollBehavior = 'smooth';
              }
            }}
            className="flex-1 flex items-end h-full overflow-x-auto sleek-scrollbar-x scroll-smooth gap-0 px-2 pb-1"
          >
            <div
              onClick={() => {
                handleFilterChange('import_id', '');
                handleFilterChange('category', activeCategory || '');
              }}
              className={`h-8 px-4 flex items-center gap-2 text-xs font-semibold translate-y-[1px] border-x border-t transition-all duration-200 whitespace-nowrap cursor-pointer rounded-t-lg
                ${filters.import_id === '' 
                  ? 'bg-surface-900 border-surface-700/60 text-primary-400 z-10 shadow-[0_-4px_12px_rgba(99,102,241,0.1)]' 
                  : 'bg-transparent border-transparent text-surface-500 hover:text-surface-300 hover:bg-surface-900/40'
                }`}
            >
              <Layers className="w-3 h-3" />
              Général
            </div>

            <DragDropContext onDragEnd={onDragEnd}>
              <Droppable droppableId="sheets" direction="horizontal">
                {(provided) => (
                  <div 
                    {...provided.droppableProps}
                    ref={provided.innerRef}
                    className="flex items-end h-full"
                  >
                    {imports
                      .filter(imp => (imp.category || DEFAULT_CATEGORY) === activeCategory)
                      .map((imp, index) => {
                      const isActive = filters.import_id.toString() === imp.id.toString();
                      const filename = (imp.filename || 'Import').replace(/\.(csv|json|xlsx)$/i, '');
                      
                      return (
                        <Draggable key={imp.id.toString()} draggableId={imp.id.toString()} index={index}>
                          {(provided, snapshot) => (
                            <div
                              ref={provided.innerRef}
                              {...provided.draggableProps}
                              {...provided.dragHandleProps}
                              onClick={() => {
                                handleFilterChange('import_id', imp.id);
                                handleFilterChange('category', ''); // On enlève le filtre catégorie quand une feuille est sélectionnée
                              }}
                              className={`h-8 px-4 flex items-center gap-2 text-xs font-medium translate-y-[1px] border-x border-t transition-all duration-200 whitespace-nowrap cursor-pointer rounded-t-lg group
                                ${isActive
                                  ? 'bg-surface-900 border-surface-700/60 text-primary-400 z-10 shadow-[0_-4px_15px_rgba(0,0,0,0.4)]' 
                                  : 'bg-transparent border-transparent text-surface-500 hover:text-surface-300 hover:bg-surface-900/40'
                                } ${snapshot.isDragging ? 'shadow-2xl bg-surface-800 scale-105 z-50 rounded-lg' : ''}`}
                            >
                              <GripHorizontal className={`w-3 h-3 transition-opacity ${isActive ? 'opacity-50' : 'opacity-0 group-hover:opacity-30'}`} />
                              <div 
                                onClick={(e) => handleToggleImportStatus(e, imp.id, imp.is_completed)}
                                className={`w-2.5 h-2.5 rounded-full transition-all cursor-pointer border-2
                                  ${imp.is_completed 
                                    ? 'bg-emerald-500 border-emerald-500/20 shadow-[0_0_8px_rgba(16,185,129,0.4)]' 
                                    : isActive ? 'bg-primary-500 border-primary-500/20 animate-pulse' : 'bg-surface-700 border-surface-600'
                                  }`} 
                                title={imp.is_completed ? "Feuille terminée" : "Cliquer pour terminer"}
                              />
                              <span className={`max-w-[150px] truncate ${imp.is_completed ? 'opacity-50 line-through decoration-emerald-500/30' : ''}`}>
                                {filename}
                              </span>
                              <span className={`text-[10px] font-bold ${isActive ? 'text-primary-600' : 'text-surface-600'}`}>
                                ({sheetCounts[imp.id]?.total ?? 0})
                              </span>
                            </div>
                          )}
                        </Draggable>
                      );
                    })}
                    {provided.placeholder}
                  </div>
                )}
              </Droppable>
            </DragDropContext>
          </div>

          <div className="px-2 flex items-center gap-2">
            <button 
              onClick={() => window.location.href = '#/import'}
              className="p-1 px-3 rounded-lg hover:bg-primary-600/10 text-primary-500 hover:text-primary-400 transition-all flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider border border-transparent hover:border-primary-500/20"
            >
               <Plus className="w-3.5 h-3.5" />
               Nouvelle Feuille
            </button>
          </div>
        </div>
      </div>

      {showManager && (
        <SheetManager 
          imports={imports} 
          counts={sheetCounts}
          folders={folders}
          onClose={() => setShowManager(false)} 
          onRefresh={loadData}
        />
      )}
    </div>
  );
}
