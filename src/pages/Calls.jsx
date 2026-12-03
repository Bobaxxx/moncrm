import { useState, useEffect, useCallback, useRef } from 'react';
import { 
  Phone, 
  PhoneCall, 
  Search, 
  Layers, 
  MapPin, 
  Clipboard,
  Copy,
  Check,
  Calendar, 
  MessageSquare, 
  X, 
  Sparkles, 
  CheckCircle2, 
  Clock, 
  FileText, 
  AlertCircle,
  Loader2,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2
} from 'lucide-react';
import { 
  getProspects, 
  updateProspect, 
  deleteProspect,
  getImportHistory,
  getImportCounts,
  getAnalyticsSummary,
  createPlanningTask,
  getFolders,
  getLinkedinContactsByProspects
} from '../services/api';
import { isKeyRole } from '../utils/linkedin';
import usePersistentState from '../hooks/usePersistentState';
import { STATUT_APPEL_COLORS, STATUT_APPEL_LABELS, INTERETS, RAISONS_PERTE } from '../utils/constants';
import { useStatuts } from '../contexts/useWorkspace';
import { CLASSEMENTS, ClassementPicker, formatEffectif, prospectInfoText } from '../components/database/ProspectTable';

// Suites possibles après un appel (espace SaaS) : met à jour le statut pipeline
const SUITES_SAAS = [
  { key: 'demo', label: '📅 Démo à caler', statut: 'echange_qualifie' },
  { key: 'mail', label: '✉️ Mail à envoyer' },
  { key: 'essai', label: '🚀 Essai lancé', statut: 'essai_actif' },
  { key: 'rappel', label: '⏰ Rappeler plus tard' },
  { key: 'abandon', label: '🚫 Abandonné', statut: 'perdu' }
];

// AppConduc : pas d'essai, mais une étape "Mail envoyé" dans le pipeline
const SUITES_APPCONDUC = [
  { key: 'demo', label: '📅 Démo à caler', statut: 'echange_qualifie' },
  { key: 'mail', label: '✉️ Mail à envoyer' },
  { key: 'mail_envoye', label: '📨 Mail envoyé', statut: 'mail_envoye' },
  { key: 'rappel', label: '⏰ Rappeler plus tard' },
  { key: 'abandon', label: '🚫 Abandonné', statut: 'perdu' }
];

// Panneau de qualification affiché sous la fiche après un appel
function QualificationPanel({ prospect, isSaas, onChange, onSchedule, onMail, mailQueued, onClose }) {
  const { offre, STATUT_LABELS } = useStatuts();
  const suites = offre === 'appconduc' ? SUITES_APPCONDUC : SUITES_SAAS;
  const chip = (active, activeCls) => `px-3 py-1.5 rounded-xl border text-xs font-bold transition-all ${active
    ? activeCls
    : 'bg-surface-900 border-surface-800 text-surface-400 hover:text-surface-100 hover:border-surface-600'}`;
  const isLost = prospect.statut === 'perdu';

  return (
    <div className="mt-4 pt-4 border-t border-surface-800/70 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-bold text-surface-400 uppercase tracking-widest">Qualifier ce prospect</p>
        <button onClick={onClose} className="p-1 rounded-lg text-surface-500 hover:text-white hover:bg-surface-800" title="Fermer">
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Intérêt */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-surface-500 w-16">Intérêt</span>
        {Object.entries(INTERETS).map(([val, it]) => (
          <button
            key={val}
            title={it.hint}
            onClick={() => onChange({ interet: prospect.interet === val ? null : val })}
            className={chip(prospect.interet === val, it.active)}
          >
            {it.emoji} {it.label}
          </button>
        ))}
      </div>

      {/* Suite (pipeline) */}
      {isSaas && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-surface-500 w-16">Suite</span>
          {suites.map(s => (
            <button
              key={s.key}
              onClick={() => {
                if (s.key === 'rappel') onSchedule();
                else if (s.key === 'mail') onMail();
                else onChange({ statut: s.statut });
              }}
              disabled={s.key === 'mail' && mailQueued}
              title={s.key === 'mail' ? (mailQueued ? 'Déjà ajouté à tes tâches du jour' : 'Ajoute "Envoyer un mail" dans tes tâches du jour') : undefined}
              className={chip((s.statut && prospect.statut === s.statut) || (s.key === 'mail' && mailQueued),
                s.key === 'abandon' ? 'bg-rose-500/20 text-rose-300 border-rose-500/50' : 'bg-primary-500/20 text-primary-200 border-primary-500/50')}
            >
              {s.key === 'mail' && mailQueued ? '✉️ Mail ajouté aux tâches ✓' : s.label}
            </button>
          ))}
          {prospect.statut && STATUT_LABELS[prospect.statut] && (
            <span className="text-[11px] text-surface-500 italic">Pipeline : {STATUT_LABELS[prospect.statut]}</span>
          )}
        </div>
      )}

      {/* Raison d'abandon */}
      {isSaas && isLost && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-surface-500 w-16">Raison</span>
          {RAISONS_PERTE.map(r => (
            <button
              key={r}
              onClick={() => onChange({ raison_perte: prospect.raison_perte === r ? null : r })}
              className={chip(prospect.raison_perte === r, 'bg-rose-500/20 text-rose-300 border-rose-500/50')}
            >
              {r}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Saisie rapide d'un numéro pour un prospect qui n'en a pas
function PhoneAdder({ onSave }) {
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    const tel = value.trim();
    if (!tel || saving) return;
    setSaving(true);
    const ok = await onSave(tel);
    setSaving(false);
    if (ok) setValue('');
  };
  return (
    <form onSubmit={submit} className="flex items-center gap-2">
      <div className="relative">
        <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-surface-500" />
        <input
          type="tel"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Ajouter un numéro"
          className="input-field pl-9 py-1.5 text-sm w-48 bg-surface-900"
        />
      </div>
      <button
        type="submit"
        disabled={!value.trim() || saving}
        className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-primary-500/15 text-primary-300 border border-primary-500/30 hover:bg-primary-500/25 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
      >
        {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
        Enregistrer
      </button>
    </form>
  );
}

export default function Calls() {
  const { DEFAULT_CATEGORY, isSaas } = useStatuts();
  const [prospects, setProspects] = useState([]);
  const [imports, setImports] = useState([]);
  // Compteurs réels par feuille : { [import_id]: { total, a_appeler } }
  const [sheetCounts, setSheetCounts] = useState({});
  const loadSheetCounts = useCallback(async () => {
    try {
      const res = await getImportCounts();
      setSheetCounts(res.data || {});
    } catch (err) {
      console.error('Error loading sheet counts:', err);
    }
  }, []);
  const [folders, setFolders] = useState([]);
  const [activeCategory, setActiveCategory] = usePersistentState('calls:category', null);
  // Dossier au montage : sert à ne pas effacer la feuille mémorisée quand on revient sur la page
  const mountedCategoryRef = useRef(activeCategory);
  const [loading, setLoading] = useState(true);
  const [callGoal, setCallGoal] = useState(() => {
    return parseInt(localStorage.getItem('daily_call_goal') || '40', 10);
  });
  const [callsToday, setCallsToday] = useState(0);
  const [showGoalModal, setShowGoalModal] = useState(false);
  const [newGoal, setNewGoal] = useState(callGoal);
  
  // Note auto-save feedback state
  const [savingNotesId, setSavingNotesId] = useState(null);

  // Retour visuel du bouton "Copier les informations"
  const [copiedInfoId, setCopiedInfoId] = useState(null);

  // Pagination states
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Tab scroll states
  const scrollRef = useRef(null);
  const [scrollPercent, setScrollPercent] = useState(0);
  const [hasOverflow, setHasOverflow] = useState(false);

  // Filters
  // Feuille, dossier et filtres gardés quand on revient sur la page
  const [filters, setFilters] = usePersistentState('calls:filters', {
    search: '',
    statut_appel: 'to_call_all', // default filter: all that need to be called
    import_id: '',
    category: '',
    departement: '',
    classement: '',
    appconduc: false,
  });
  
  // Scheduler State
  const [schedulingProspect, setSchedulingProspect] = useState(null);
  // Fiche dont le panneau "Qualifier" est ouvert
  const [qualifyingId, setQualifyingId] = useState(null);
  // Prospects pour lesquels une tâche "mail à envoyer" a été créée pendant cette session
  const [mailQueuedIds, setMailQueuedIds] = useState(() => new Set());
  // Contacts LinkedIn trouvés, par prospect (page Contacts LinkedIn)
  const [linkedinByProspect, setLinkedinByProspect] = useState({});
  const [callbackDate, setCallbackDate] = useState('');
  const [callbackTime, setCallbackTime] = useState('09:00');
  const [callbackNotes, setCallbackNotes] = useState('');
  const [scheduling, setScheduling] = useState(false);

  // Scroll functions for tabs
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

  const scrollTabs = (direction) => {
    if (scrollRef.current) {
      const { clientWidth } = scrollRef.current;
      const offset = direction === 'left' ? -clientWidth / 2 : clientWidth / 2;
      scrollRef.current.scrollLeft += offset;
    }
  };

  // Load Metadata (imports, folders)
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

      // Select initial category
      let initialCategory = activeCategory;
      if (!initialCategory) {
        if (fetchedFolders.length > 0) {
          initialCategory = fetchedFolders[0].name;
        } else if (fetchedImports.length > 0) {
          const categories = [...new Set(fetchedImports.map(i => i.category || DEFAULT_CATEGORY))];
          if (categories.length > 0) initialCategory = categories[0];
        }
      }
      // Dossier déjà mémorisé : on garde aussi la feuille ouverte
      if (initialCategory && initialCategory !== activeCategory) {
        setActiveCategory(initialCategory);
      }
    } catch (err) {
      console.error('Error loading metadata:', err);
    }
  };

  // Load Today's Call Count
  const loadStats = async () => {
    try {
      const res = await getAnalyticsSummary();
      setCallsToday(res.data.appels || 0);
    } catch (err) {
      console.error('Error loading analytics summary:', err);
    }
  };

  // Load Prospects
  const loadProspects = useCallback(async (isLoadMore = false) => {
    if (isLoadMore) setLoadingMore(true);
    else setLoading(true);

    try {
      const currentPage = isLoadMore ? page + 1 : 1;
      const params = {
        search: filters.search,
        departement: filters.departement,
        classement: filters.classement || undefined,
        appconduc: filters.appconduc ? 'true' : undefined,
        page: currentPage,
        limit: 50,
      };

      if (filters.import_id) {
        params.import_id = filters.import_id;
      } else if (filters.category) {
        params.category = filters.category;
      }

      if (filters.statut_appel !== 'all') {
        params.statut_appel = filters.statut_appel;
      }

      const res = await getProspects(params);
      const resData = res.data;
      const list = resData.data || [];

      if (isLoadMore) {
        setProspects(prev => [...prev, ...list]);
        setPage(currentPage);
      } else {
        setProspects(list);
        setPage(1);
      }

      setHasMore(resData.hasMore);

      // Contacts LinkedIn des prospects affichés (non bloquant)
      if (list.length) {
        getLinkedinContactsByProspects(list.map(p => p.id))
          .then(r => setLinkedinByProspect(prev => ({ ...(isLoadMore ? prev : {}), ...(r.data || {}) })))
          .catch(err => console.error('LinkedIn contacts error:', err));
      }
    } catch (err) {
      console.error('Error loading prospects:', err);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [filters, page]);

  useEffect(() => {
    loadMetadata();
    loadStats();
    loadSheetCounts();
  }, []);

  // Synchronize category filter with activeCategory
  useEffect(() => {
    if (!activeCategory) return;
    // Retour sur la page avec le même dossier : on ne touche pas à la feuille sélectionnée
    // Même dossier qu'avant (retour sur la page) : rien à changer
    if (activeCategory === mountedCategoryRef.current) return;
    mountedCategoryRef.current = activeCategory;
    setFilters(prev => ({ ...prev, category: activeCategory, import_id: '' }));
  }, [activeCategory, setFilters]);

  // Trigger loading when filters change
  useEffect(() => {
    loadProspects(false);
  }, [filters]);

  // Note de classement manuelle (A / B / C)
  const handleClassementChange = async (prospect, classement) => {
    const previous = prospect.classement ?? null;
    setProspects(prev => prev.map(p => p.id === prospect.id ? { ...p, classement } : p));
    try {
      await updateProspect(prospect.id, { classement });
    } catch (err) {
      console.error('Error updating classement:', err);
      setProspects(prev => prev.map(p => p.id === prospect.id ? { ...p, classement: previous } : p));
      alert('Impossible d\'enregistrer la note : ' + (err.response?.data?.error || err.message));
    }
  };

  // Marqueur "à rappeler pour AppConduc"
  const handleToggleAppconduc = async (prospect) => {
    const next = !prospect.appconduc;
    setProspects(prev => prev.map(p => p.id === prospect.id ? { ...p, appconduc: next } : p));
    try {
      await updateProspect(prospect.id, { appconduc: next });
    } catch (err) {
      console.error('Error updating appconduc:', err);
      setProspects(prev => prev.map(p => p.id === prospect.id ? { ...p, appconduc: !next } : p));
      alert("Impossible d'enregistrer AppConduc : " + (err.response?.data?.error || err.message));
    }
  };

  // Ajout d'un numéro directement depuis la fiche d'appel
  const handleSavePhone = async (prospect, telephone) => {
    try {
      await updateProspect(prospect.id, { telephone });
      setProspects(prev => prev.map(p => p.id === prospect.id ? { ...p, telephone } : p));
      return true;
    } catch (err) {
      console.error('Error saving phone:', err);
      alert("Impossible d'enregistrer le numéro : " + (err.response?.data?.error || err.message));
      return false;
    }
  };

  // Qualification après appel (intérêt, suite pipeline, raison d'abandon)
  const handleQualify = async (prospect, changes) => {
    const previous = Object.fromEntries(Object.keys(changes).map(k => [k, prospect[k] ?? null]));
    setProspects(prev => prev.map(p => p.id === prospect.id ? { ...p, ...changes } : p));
    try {
      await updateProspect(prospect.id, changes);
    } catch (err) {
      console.error('Error qualifying prospect:', err);
      setProspects(prev => prev.map(p => p.id === prospect.id ? { ...p, ...previous } : p));
      alert("Impossible d'enregistrer : " + (err.response?.data?.error || err.message));
    }
  };

  // Suite "Mail à envoyer" : crée une tâche dans les Tâches du jour, liée au prospect
  const handleMailToSend = async (prospect) => {
    if (mailQueuedIds.has(prospect.id)) return;
    const pad = (n) => String(n).padStart(2, '0');
    const now = new Date();
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    setMailQueuedIds(prev => new Set(prev).add(prospect.id));
    try {
      await createPlanningTask({
        titre: `✉️ Envoyer un mail à ${prospect.nom_entreprise}${prospect.dirigeant ? ` (${prospect.dirigeant})` : ''}`,
        description: [prospect.telephone, prospect.notes].filter(Boolean).join('\n'),
        type: 'todo',
        date: today,
        heure_debut: null,
        heure_fin: null,
        prospect_id: prospect.id,
        couleur: '#8b5cf6',
        completed: false
      });
    } catch (err) {
      console.error('Error creating mail task:', err);
      setMailQueuedIds(prev => { const next = new Set(prev); next.delete(prospect.id); return next; });
      alert("Impossible d'ajouter la tâche : " + (err.response?.data?.error || err.message));
    }
  };

  // Update call status
  const handleUpdateStatus = async (prospect, newStatus) => {
    try {
      // Optimistic update
      setProspects(prev => prev.map(p => p.id === prospect.id ? { ...p, statut_appel: newStatus } : p));
      
      const res = await updateProspect(prospect.id, { statut_appel: newStatus });
      // Le serveur peut aussi avancer le pipeline (AppConduc : À contacter -> Appelé)
      if (res.data?.statut && res.data.statut !== prospect.statut) {
        setProspects(prev => prev.map(p => p.id === prospect.id ? { ...p, statut: res.data.statut } : p));
      }

      // Le prospect a répondu : on propose de le qualifier tout de suite
      if (newStatus === 'appele' || newStatus === 'pas_interesse') setQualifyingId(prospect.id);
      
      // Refresh daily calls count from API
      loadStats();
      loadSheetCounts();
      
    } catch (err) {
      console.error('Error updating prospect status:', err);
      loadProspects(false); // Rollback
    }
  };

  // Delete prospect
  const handleDelete = async (id) => {
    if (!confirm('Supprimer ce prospect définitivement ?')) return;
    try {
      await deleteProspect(id);
      setProspects(prev => prev.filter(p => p.id !== id));
      loadStats();
      loadSheetCounts();
    } catch (err) {
      console.error('Delete error:', err);
      alert('Erreur lors de la suppression');
    }
  };

  // Copie toutes les infos du prospect (même format que la Base de données)
  const handleCopyInfo = (prospect) => {
    navigator.clipboard.writeText(prospectInfoText(prospect));
    setCopiedInfoId(prospect.id);
    setTimeout(() => setCopiedInfoId(null), 2000);
  };

  // Copy to clipboard
  const handleCopyPhone = (phone, id) => {
    navigator.clipboard.writeText(phone);
    // Temporary visual feedback
    const btn = document.getElementById(`copy-btn-${id}`);
    if (btn) {
      const originalHtml = btn.innerHTML;
      btn.innerHTML = 'Copié !';
      btn.classList.add('text-emerald-400');
      setTimeout(() => {
        btn.innerHTML = originalHtml;
        btn.classList.remove('text-emerald-400');
      }, 1500);
    }
  };

  // Save Notes
  const handleSaveNotes = async (id, notesVal) => {
    try {
      setSavingNotesId(id);
      await updateProspect(id, { notes: notesVal });
      setProspects(prev => prev.map(p => p.id === id ? { ...p, notes: notesVal } : p));
    } catch (err) {
      console.error('Error saving notes:', err);
    } finally {
      setSavingNotesId(null);
    }
  };

  // Open Callback Scheduler
  const openScheduler = (prospect) => {
    setSchedulingProspect(prospect);
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    setCallbackDate(tomorrow.toISOString().split('T')[0]);
    setCallbackTime('10:00');
    setCallbackNotes(`Rappel suite à prospection téléphonique.`);
  };

  // Submit Callback Task
  const handleScheduleCallback = async (e) => {
    e.preventDefault();
    if (!schedulingProspect) return;

    try {
      setScheduling(true);
      
      // 1. Create planning task
      await createPlanningTask({
        titre: `Appel: ${schedulingProspect.nom_entreprise}`,
        description: callbackNotes,
        type: 'appel',
        date: callbackDate,
        heure_debut: callbackTime,
        heure_fin: null,
        completed: false,
        prospect_id: schedulingProspect.id,
        couleur: '#6366f1' // Indigo
      });

      // 2. Set prospect status to 'a_rappeler' and copy notes to prospect
      const updatedNotes = callbackNotes 
        ? (schedulingProspect.notes ? `${schedulingProspect.notes}\n${callbackNotes}` : callbackNotes)
        : schedulingProspect.notes;

      setProspects(prev => prev.map(p => p.id === schedulingProspect.id ? { 
        ...p, 
        statut_appel: 'a_rappeler',
        notes: updatedNotes
      } : p));
      
      await updateProspect(schedulingProspect.id, { 
        statut_appel: 'a_rappeler',
        notes: updatedNotes
      });
      
      loadStats();
      setSchedulingProspect(null);
    } catch (err) {
      console.error('Error scheduling callback:', err);
    } finally {
      setScheduling(false);
    }
  };

  const handleSaveGoal = () => {
    localStorage.setItem('daily_call_goal', newGoal.toString());
    setCallGoal(newGoal);
    setShowGoalModal(false);
  };

  // Stats computation
  const percentComplete = Math.min(Math.round((callsToday / callGoal) * 100), 100);

  return (
    <div className="h-[calc(100vh-120px)] flex flex-col gap-4 animate-fade-in relative max-w-6xl mx-auto">
      {/* Header and Call Goal Counter */}
      <div className="flex flex-col lg:flex-row justify-between items-stretch gap-6 flex-shrink-0">
        <div className="flex-1">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-primary-500/10 border border-primary-500/20 flex items-center justify-center text-primary-400">
              <PhoneCall className="w-5 h-5" />
            </div>
            <h1 className="text-3xl font-bold text-surface-50">Appels du jour</h1>
          </div>
          <p className="text-surface-500 mt-2">
            Passez vos appels, qualifiez vos prospects et gérez vos relances téléphoniques en direct.
          </p>
        </div>

        {/* Goal Card */}
        <div className="glass-card p-5 lg:w-96 flex items-center gap-5 relative overflow-hidden group flex-shrink-0">
          <div className="relative w-18 h-18 flex items-center justify-center flex-shrink-0">
            {/* SVG circle progress */}
            <svg className="w-full h-full transform -rotate-90">
              <circle
                cx="36"
                cy="36"
                r="30"
                className="stroke-surface-800"
                strokeWidth="6"
                fill="transparent"
              />
              <circle
                cx="36"
                cy="36"
                r="30"
                className="stroke-primary-500 transition-all duration-1000 ease-out"
                strokeWidth="6"
                fill="transparent"
                strokeDasharray={`${2 * Math.PI * 30}`}
                strokeDashoffset={`${2 * Math.PI * 30 * (1 - percentComplete / 100)}`}
              />
            </svg>
            <span className="absolute text-sm font-bold text-white">{percentComplete}%</span>
          </div>

          <div className="flex-1">
            <div className="flex justify-between items-center">
              <p className="text-xs font-semibold text-surface-500 uppercase tracking-wider">Objectif journalier</p>
              <button 
                onClick={() => { setNewGoal(callGoal); setShowGoalModal(true); }}
                className="text-[10px] font-bold text-primary-400 hover:text-primary-300 uppercase tracking-wider"
              >
                Modifier
              </button>
            </div>
            <p className="text-2xl font-bold mt-1 text-white">
              {callsToday} <span className="text-surface-500 text-sm">/ {callGoal} appels</span>
            </p>
            <p className="text-xs text-surface-500 mt-1">
              {callsToday >= callGoal ? "Objectif atteint ! Félicitations !" : `${callGoal - callsToday} appels restants.`}
            </p>
          </div>
        </div>
      </div>

      {/* Filter Panel */}
      <div className="glass-card p-5 flex-shrink-0">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {/* Search bar */}
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-surface-500" />
            <input
              type="text"
              placeholder="Rechercher nom, téléphone..."
              value={filters.search}
              onChange={(e) => setFilters(prev => ({ ...prev, search: e.target.value }))}
              className="input-field pl-10 text-sm py-2.5"
            />
          </div>

          {/* Status filter */}
          <div className="relative">
            <Layers className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-surface-500" />
            <select
              value={filters.statut_appel}
              onChange={(e) => setFilters(prev => ({ ...prev, statut_appel: e.target.value }))}
              className="input-field pl-10 text-sm py-2.5 appearance-none bg-surface-900 shadow-xl"
            >
              <option value="to_call_all">📞 À appeler / relancer (Filtre intelligent)</option>
              <option value="all">Tout afficher</option>
              <option value="a_appeler">À appeler</option>
              <option value="a_rappeler">À rappeler</option>
              <option value="message_laisse">Message laissé</option>
              <option value="appele">Appelé (Répondu)</option>
              <option value="pas_interesse">Pas intéressé</option>
            </select>
          </div>

          {/* Department Filter */}
          <div className="relative">
            <MapPin className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-surface-500" />
            <input
              type="text"
              placeholder="Département (ex: 75, 69)"
              value={filters.departement}
              onChange={(e) => setFilters(prev => ({ ...prev, departement: e.target.value }))}
              className="input-field pl-10 text-sm py-2.5"
            />
          </div>

          {/* Note de classement (SaaS) */}
          {isSaas && (
            <select
              value={filters.classement}
              onChange={(e) => setFilters(prev => ({ ...prev, classement: e.target.value }))}
              className="input-field text-sm py-2.5 appearance-none bg-surface-900 shadow-xl"
            >
              <option value="">Toutes les notes</option>
              {Object.entries(CLASSEMENTS).map(([val, { label }]) => (
                <option key={val} value={val}>{label}</option>
              ))}
              <option value="none">Pas encore noté</option>
            </select>
          )}

          {/* Prospects marqués pour AppConduc */}
          <label className="flex items-center gap-2 text-sm text-surface-300 bg-surface-900 border border-surface-800 rounded-xl px-3 py-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={filters.appconduc}
              onChange={(e) => setFilters(prev => ({ ...prev, appconduc: e.target.checked }))}
              className="accent-violet-500"
            />
            AppConduc seulement
          </label>
        </div>
      </div>

      {/* Main Calling Queue Section (Height-adaptive) */}
      <div className="flex-1 min-h-0 bg-surface-900/20 border border-surface-800/40 rounded-xl overflow-hidden flex flex-col">
        <div className="flex-1 overflow-y-auto p-4 space-y-4 no-scrollbar">
          {loading && prospects.length === 0 ? (
            <div className="h-full flex items-center justify-center">
              <Loader2 className="w-10 h-10 text-primary-500 animate-spin" />
            </div>
          ) : prospects.length === 0 ? (
            <div className="h-full flex flex-col justify-center items-center text-center space-y-4 p-8">
              <Phone className="w-14 h-14 text-surface-600 opacity-30 animate-pulse-soft" />
              <h3 className="text-xl font-bold text-surface-300">Aucun prospect dans cette catégorie</h3>
              <p className="text-sm text-surface-500 max-w-md">
                Tous les prospects de ce fichier ont été appelés ou n'existent pas avec les critères sélectionnés.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4">
                {prospects.map((prospect) => {
                  const statusColorObj = STATUT_APPEL_COLORS[prospect.statut_appel || 'a_appeler'] || STATUT_APPEL_COLORS.a_appeler;
                  
                  return (
                    <div key={prospect.id} className="glass-card p-5 hover:border-surface-800 transition-all group">
                    <div className="flex flex-col md:flex-row gap-5 items-start md:items-stretch">
                      {/* Left Side: Enterprise Details */}
                      <div className="flex-1 min-w-0 space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-3 min-w-0">
                              <h3 className="text-base font-bold text-white truncate group-hover:text-primary-400 transition-colors">
                                {prospect.nom_entreprise}
                              </h3>
                              {isSaas && (
                                <ClassementPicker
                                  value={prospect.classement}
                                  onChange={(val) => handleClassementChange(prospect, val)}
                                />
                              )}
                              <button
                                type="button"
                                onClick={() => handleToggleAppconduc(prospect)}
                                title={prospect.appconduc ? 'Retirer de la liste AppConduc' : 'À rappeler pour AppConduc'}
                                className={`flex items-center gap-1.5 px-2 py-0.5 rounded-lg text-[11px] font-bold border transition-all shrink-0
                                  ${prospect.appconduc
                                    ? 'bg-violet-500/15 text-violet-300 border-violet-500/40'
                                    : 'text-surface-500 border-surface-700 hover:text-violet-300 hover:border-violet-500/40'}`}
                              >
                                <input type="checkbox" readOnly checked={!!prospect.appconduc} className="accent-violet-500 pointer-events-none" tabIndex={-1} />
                                AppConduc
                              </button>
                            </div>
                            <div className="flex flex-wrap gap-2 items-center mt-1 text-xs text-surface-500">
                              {prospect.departement && (
                                <span className="flex items-center gap-1">
                                  <MapPin className="w-3 h-3 text-primary-400" />
                                  {prospect.departement}
                                </span>
                              )}
                              {isSaas && prospect.effectif && (
                                <span className="bg-surface-900 border border-surface-800 px-2 py-0.5 rounded text-[10px] font-semibold text-surface-300" title={prospect.effectif}>
                                  {formatEffectif(prospect.effectif)} sal.
                                </span>
                              )}
                              {prospect.import_history?.category && (
                                <span className="bg-surface-900 border border-surface-800 px-2 py-0.5 rounded text-[10px] font-medium text-surface-400">
                                  {prospect.import_history.category}
                                </span>
                              )}
                            </div>
                          </div>
                          
                          {/* Current Status Badge & Action */}
                          <div className="flex items-center gap-2">
                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border uppercase tracking-wider ${statusColorObj.bg} ${statusColorObj.text} ${statusColorObj.border}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${statusColorObj.dot}`} />
                              {STATUT_APPEL_LABELS[prospect.statut_appel || 'a_appeler']}
                            </span>
                            <button
                              onClick={() => handleCopyInfo(prospect)}
                              className={`p-1.5 rounded-lg transition-all ${copiedInfoId === prospect.id ? 'text-emerald-400 bg-emerald-500/10' : 'text-surface-500 hover:text-white hover:bg-surface-800'}`}
                              title="Copier les informations"
                            >
                              {copiedInfoId === prospect.id ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                            </button>
                            <button
                              onClick={() => handleDelete(prospect.id)}
                              className="p-1.5 text-surface-500 hover:text-red-500 hover:bg-red-500/10 rounded-lg transition-all"
                              title="Supprimer définitivement ce prospect"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {/* Phone block */}
                        {prospect.telephone ? (
                        <div className="flex items-center gap-3">
                          <a 
                            href={`tel:${prospect.telephone}`}
                            className="flex items-center gap-2 text-primary-400 hover:text-primary-300 font-bold text-sm bg-primary-500/5 hover:bg-primary-500/10 border border-primary-500/10 hover:border-primary-500/20 px-3.5 py-1.5 rounded-xl transition-all"
                          >
                            <Phone className="w-4 h-4" />
                            {prospect.telephone}
                          </a>
                          <button 
                            id={`copy-btn-${prospect.id}`}
                            onClick={() => handleCopyPhone(prospect.telephone, prospect.id)}
                            className="p-2 text-surface-500 hover:text-white rounded-lg hover:bg-surface-800 transition-all"
                            title="Copier le numéro"
                          >
                            <Clipboard className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        ) : (
                        <div className="flex flex-wrap items-center gap-3">
                          <PhoneAdder onSave={(tel) => handleSavePhone(prospect, tel)} />
                          <a
                            href={`https://www.google.com/search?q=${encodeURIComponent([prospect.nom_entreprise, prospect.ville].filter(Boolean).join(' ') + ' téléphone')}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs font-semibold text-primary-400 hover:text-primary-300 underline-offset-2 hover:underline"
                            title="Chercher le numéro sur Google"
                          >
                            Chercher sur Google
                          </a>
                        </div>
                        )}

                        {/* Contacts LinkedIn : qui demander au téléphone */}
                        {linkedinByProspect[prospect.id]?.length > 0 && (() => {
                          const contacts = [...linkedinByProspect[prospect.id]].sort((a, b) => isKeyRole(b.poste) - isKeyRole(a.poste));
                          return (
                            <div className="pt-1">
                              <p className="text-[10px] font-semibold text-surface-500 uppercase tracking-wider mb-1">
                                Contacts LinkedIn ({contacts.length})
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {contacts.slice(0, 4).map(c => (
                                  <a
                                    key={c.id}
                                    href={c.linkedin_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={`text-[11px] px-2 py-1 rounded-lg border transition-colors max-w-[260px] truncate ${isKeyRole(c.poste)
                                      ? 'bg-amber-500/10 border-amber-500/30 text-amber-200 hover:bg-amber-500/20'
                                      : 'bg-surface-900 border-surface-800 text-surface-300 hover:text-white'}`}
                                    title={[c.nom, c.poste].filter(Boolean).join(' · ')}
                                  >
                                    <span className="font-semibold">{c.nom}</span>
                                    {c.poste && <span className="opacity-70"> · {c.poste}</span>}
                                  </a>
                                ))}
                                {contacts.length > 4 && (
                                  <a href="#/linkedin" className="text-[11px] px-2 py-1 text-surface-500 hover:text-white">
                                    +{contacts.length - 4} autres
                                  </a>
                                )}
                              </div>
                            </div>
                          );
                        })()}

                        {/* Quick Notes Textarea */}
                        <div className="pt-2">
                          <div className="flex justify-between items-center mb-1">
                            <label className="text-[10px] font-semibold text-surface-500 uppercase tracking-wider flex items-center gap-1">
                              <FileText className="w-3 h-3 text-surface-500" /> Notes du prospect
                            </label>
                            {savingNotesId === prospect.id && (
                              <span className="text-[9px] text-primary-400 animate-pulse">Sauvegarde...</span>
                            )}
                          </div>
                          <textarea
                            value={prospect.notes || ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setProspects(prev => prev.map(p => p.id === prospect.id ? { ...p, notes: val } : p));
                            }}
                            onBlur={(e) => handleSaveNotes(prospect.id, e.target.value)}
                            placeholder="Ajouter une note (besoins, relances...)"
                            rows="2"
                            className="input-field text-xs py-2 px-3 resize-none bg-surface-950/40"
                          />
                        </div>
                      </div>

                      {/* Divider line */}
                      <div className="w-full md:w-px bg-surface-900 md:my-0 my-1 self-stretch" />

                      {/* Right Side: Quick Action Buttons */}
                      <div className="w-full md:w-64 flex flex-col justify-center gap-2">
                        <p className="text-[10px] font-bold text-surface-500 uppercase tracking-widest text-center md:text-left mb-1">
                          Résultat de l'appel
                        </p>
                        
                        <button 
                          onClick={() => handleUpdateStatus(prospect, 'appele')}
                          className={`w-full py-2 px-3 rounded-xl border font-bold text-xs flex items-center justify-between transition-all 
                            ${prospect.statut_appel === 'appele' 
                              ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400' 
                              : 'bg-surface-900 border-surface-800 text-surface-300 hover:bg-emerald-500/10 hover:border-emerald-500/20 hover:text-emerald-400'}`}
                        >
                          <span>✔️ Appelé (Répondu)</span>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        </button>

                        <button 
                          onClick={() => handleUpdateStatus(prospect, 'message_laisse')}
                          className={`w-full py-2 px-3 rounded-xl border font-bold text-xs flex items-center justify-between transition-all 
                            ${prospect.statut_appel === 'message_laisse' 
                              ? 'bg-slate-500/20 border-slate-500/50 text-slate-400' 
                              : 'bg-surface-900 border-surface-800 text-surface-300 hover:bg-slate-500/10 hover:border-slate-500/20 hover:text-slate-400'}`}
                        >
                          <span>✉️ Message laissé</span>
                          <MessageSquare className="w-3.5 h-3.5" />
                        </button>

                        <button 
                          onClick={() => openScheduler(prospect)}
                          className={`w-full py-2 px-3 rounded-xl border font-bold text-xs flex items-center justify-between transition-all 
                            ${prospect.statut_appel === 'a_rappeler' 
                              ? 'bg-indigo-500/20 border-indigo-500/50 text-indigo-400' 
                              : 'bg-surface-900 border-surface-800 text-surface-300 hover:bg-indigo-500/10 hover:border-indigo-500/20 hover:text-indigo-400'}`}
                        >
                          <span>📅 À rappeler (Programmer)</span>
                          <Clock className="w-3.5 h-3.5" />
                        </button>

                        <button 
                          onClick={() => handleUpdateStatus(prospect, 'pas_interesse')}
                          className={`w-full py-2 px-3 rounded-xl border font-bold text-xs flex items-center justify-between transition-all 
                            ${prospect.statut_appel === 'pas_interesse' 
                              ? 'bg-rose-500/20 border-rose-500/50 text-rose-400' 
                              : 'bg-surface-900 border-surface-800 text-surface-300 hover:bg-rose-500/10 hover:border-rose-500/20 hover:text-rose-400'}`}
                        >
                          <span>❌ Pas intéressé</span>
                          <X className="w-3.5 h-3.5" />
                        </button>

                        <button
                          onClick={() => setQualifyingId(qualifyingId === prospect.id ? null : prospect.id)}
                          className="w-full py-1.5 px-3 rounded-xl text-[11px] font-bold text-surface-400 hover:text-white hover:bg-surface-800 flex items-center justify-center gap-1.5 transition-all"
                        >
                          {prospect.interet && INTERETS[prospect.interet] ? `${INTERETS[prospect.interet].emoji} ${INTERETS[prospect.interet].label} · ` : ''}
                          {qualifyingId === prospect.id ? 'Fermer la qualification' : 'Qualifier'}
                        </button>
                      </div>
                    </div>

                    {qualifyingId === prospect.id && (
                      <QualificationPanel
                        prospect={prospect}
                        isSaas={isSaas}
                        onChange={(changes) => handleQualify(prospect, changes)}
                        onSchedule={() => openScheduler(prospect)}
                        onMail={() => handleMailToSend(prospect)}
                        mailQueued={mailQueuedIds.has(prospect.id)}
                        onClose={() => setQualifyingId(null)}
                      />
                    )}
                    </div>
                  );
                })}
              </div>

              {/* Load More Button */}
              {hasMore && (
                <div className="p-4 flex justify-center">
                  <button 
                    onClick={() => loadProspects(true)}
                    disabled={loadingMore}
                    className="px-8 py-3 bg-surface-900 border border-surface-800 rounded-2xl text-primary-400 font-bold text-xs uppercase tracking-widest hover:bg-surface-800 transition-all disabled:opacity-50 flex items-center gap-3 shadow-xl"
                  >
                    {loadingMore ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-primary-500" />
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
            </>
          )}
        </div>

        {/* Bottom Tab Bar */}
        <div className="bg-surface-950 border-t border-surface-800/60 h-10 flex items-center px-1 flex-shrink-0">
          <div className="flex items-center gap-1 border-r border-surface-800 px-2 mr-2">
            <button onClick={() => scrollTabs('left')} className="p-1 hover:bg-surface-800 rounded transition-colors text-surface-500">
              <ChevronLeft className="w-4 h-4" />
            </button>
            
            {hasOverflow && (
              <div className="w-24 mx-1 flex items-center">
                <input 
                  type="range" 
                  min="0" 
                  max="100" 
                  step="0.1"
                  value={scrollPercent}
                  onChange={handleSliderChange}
                  className="w-full h-1 bg-surface-800 rounded-lg appearance-none cursor-pointer accent-primary-500 opacity-60 hover:opacity-100"
                />
              </div>
            )}

            <button onClick={() => scrollTabs('right')} className="p-1 hover:bg-surface-800 rounded transition-colors text-surface-500">
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Folder tabs (Trades/Corps de métier) */}
          <div className="flex items-center gap-1 border-r border-surface-800 px-2 mr-2 overflow-x-auto no-scrollbar max-w-[320px]">
            {folders.map(folder => (
              <button
                key={folder.id}
                onClick={() => setActiveCategory(folder.name)}
                className={`px-2.5 py-0.5 rounded text-[9px] font-bold uppercase transition-all whitespace-nowrap flex items-center gap-1
                  ${activeCategory === folder.name 
                    ? 'bg-primary-500/20 text-primary-400 border border-primary-500/30' 
                    : 'bg-surface-800/40 text-surface-500 hover:text-surface-300 border border-transparent'
                  }`}
              >
                <Layers className="w-2.5 h-2.5" />
                {folder.name}
              </button>
            ))}
          </div>

          {/* Sheets tabs (CSV imports) */}
          <div 
            ref={scrollRef}
            onScroll={handleScroll}
            onWheel={(e) => {
              if (scrollRef.current) {
                scrollRef.current.style.scrollBehavior = 'auto';
                scrollRef.current.scrollLeft += e.deltaY;
                scrollRef.current.style.scrollBehavior = 'smooth';
              }
            }}
            className="flex-1 flex items-end h-full overflow-x-auto sleek-scrollbar-x scroll-smooth gap-0 px-2 pb-1"
          >
            {/* General category tab */}
            <div
              onClick={() => setFilters(prev => ({ ...prev, import_id: '', category: activeCategory || '' }))}
              className={`h-8 px-4 flex items-center gap-2 text-xs font-semibold translate-y-[1px] border-x border-t transition-all duration-200 whitespace-nowrap cursor-pointer rounded-t-lg
                ${filters.import_id === '' 
                  ? 'bg-surface-900 border-surface-700/60 text-primary-400 z-10 shadow-[0_-4px_12px_rgba(99,102,241,0.1)]' 
                  : 'bg-transparent border-transparent text-surface-500 hover:text-surface-300 hover:bg-surface-900/40'
                }`}
            >
              <Layers className="w-3 h-3" />
              Général
            </div>

            {/* Sheets items */}
            {imports
              .filter(imp => (imp.category || DEFAULT_CATEGORY) === activeCategory)
              .map((imp) => {
                const isActive = filters.import_id.toString() === imp.id.toString();
                const filename = (imp.filename || 'Import').replace('.csv', '').replace('.json', '');
                
                return (
                  <div
                    key={imp.id}
                    onClick={() => setFilters(prev => ({ ...prev, import_id: imp.id, category: '' }))}
                    className={`h-8 px-4 flex items-center gap-2 text-xs font-medium translate-y-[1px] border-x border-t transition-all duration-200 whitespace-nowrap cursor-pointer rounded-t-lg
                      ${isActive
                        ? 'bg-surface-900 border-surface-700/60 text-primary-400 z-10 shadow-[0_-4px_15px_rgba(0,0,0,0.4)]' 
                        : 'bg-transparent border-transparent text-surface-500 hover:text-surface-300 hover:bg-surface-900/40'
                      }`}
                  >
                    <div className={`w-2 h-2 rounded-full ${imp.is_completed ? 'bg-emerald-500' : 'bg-surface-600'}`} />
                    <span className="max-w-[130px] truncate">{filename}</span>
                    <span
                      className="text-[10px] text-surface-600"
                      title={`${sheetCounts[imp.id]?.a_appeler ?? 0} à appeler sur ${sheetCounts[imp.id]?.total ?? 0} prospects dans la feuille`}
                    >
                      ({sheetCounts[imp.id]?.a_appeler ?? 0}/{sheetCounts[imp.id]?.total ?? 0})
                    </span>
                  </div>
                );
              })}
          </div>
        </div>
      </div>

      {/* Goal Update Modal */}
      {showGoalModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fade-in">
          <div className="glass-card max-w-sm w-full p-6 space-y-4 animate-scale-in border-surface-800">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-white">Objectif d'appels</h3>
              <button 
                onClick={() => setShowGoalModal(false)}
                className="p-1 hover:bg-surface-800 rounded-lg text-surface-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <div className="space-y-2">
              <label className="text-xs font-semibold text-surface-400">Objectif quotidien</label>
              <input
                type="number"
                min="1"
                max="200"
                value={newGoal}
                onChange={(e) => setNewGoal(Math.max(1, parseInt(e.target.value) || 1))}
                className="input-field text-sm font-semibold"
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button 
                onClick={() => setShowGoalModal(false)}
                className="flex-1 btn-secondary text-xs py-2.5"
              >
                Annuler
              </button>
              <button 
                onClick={handleSaveGoal}
                className="flex-1 btn-primary text-xs py-2.5"
              >
                Enregistrer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Callback Scheduler Modal */}
      {schedulingProspect && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 animate-fade-in">
          <form onSubmit={handleScheduleCallback} className="glass-card max-w-md w-full p-6 space-y-4 animate-scale-in border-surface-800">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <Calendar className="w-5 h-5 text-indigo-400" /> Programmer un Rappel
              </h3>
              <button 
                type="button"
                onClick={() => setSchedulingProspect(null)}
                className="p-1 hover:bg-surface-800 rounded-lg text-surface-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-surface-400">
              Relance téléphonique pour <strong className="text-white">{schedulingProspect.nom_entreprise}</strong>.
            </p>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-surface-400">Date</label>
                <input
                  type="date"
                  required
                  value={callbackDate}
                  onChange={(e) => setCallbackDate(e.target.value)}
                  className="input-field text-sm py-2"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-surface-400">Heure</label>
                <input
                  type="time"
                  required
                  value={callbackTime}
                  onChange={(e) => setCallbackTime(e.target.value)}
                  className="input-field text-sm py-2"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-surface-400">Notes de relance</label>
              <textarea
                value={callbackNotes}
                onChange={(e) => setCallbackNotes(e.target.value)}
                placeholder={isSaas ? 'Ex : rappeler le gérant pour caler la démo...' : 'Ex : proposer la maquette...'}
                rows="3"
                className="input-field text-sm resize-none"
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button 
                type="button"
                onClick={() => setSchedulingProspect(null)}
                className="flex-1 btn-secondary text-xs py-2.5"
                disabled={scheduling}
              >
                Annuler
              </button>
              <button 
                type="submit"
                className="flex-1 btn-primary bg-indigo-600 hover:bg-indigo-500 border-indigo-600 hover:border-indigo-500 text-xs py-2.5 flex items-center justify-center gap-2"
                disabled={scheduling}
              >
                {scheduling ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    Planifier
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
