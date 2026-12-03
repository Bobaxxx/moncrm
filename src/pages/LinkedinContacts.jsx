import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  UserSearch,
  Loader2,
  AlertCircle,
  Play,
  Square,
  RefreshCw,
  Search,
  ExternalLink,
  Trash2,
  UserRound,
  Phone,
  Star
} from 'lucide-react';
import {
  getImportHistory,
  getFolders,
  getLinkedinStatus,
  getLinkedinPending,
  runLinkedinBatch,
  getLinkedinContacts,
  searchProspectLinkedin,
  deleteLinkedinContact
} from '../services/api';
import { useWorkspace } from '../contexts/useWorkspace';
import { formatEffectif } from '../components/database/ProspectTable';
import { isKeyRole, xrayGoogleUrl } from '../utils/linkedin';
import usePersistentState from '../hooks/usePersistentState';

function ContactRow({ contact, onDelete }) {
  const key = isKeyRole(contact.poste);
  return (
    <div className="group flex items-center gap-3 py-2 px-3 rounded-lg hover:bg-surface-900/60">
      <UserRound className={`w-4 h-4 shrink-0 ${key ? 'text-amber-400' : 'text-surface-600'}`} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-sm font-semibold text-white truncate">{contact.nom}</span>
          {key && (
            <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded border bg-amber-500/10 text-amber-300 border-amber-500/30">
              <Star className="w-2.5 h-2.5" /> Clé
            </span>
          )}
        </div>
        <p className="text-xs text-surface-400 truncate" title={contact.extrait || ''}>
          {contact.poste || <span className="italic text-surface-600">Poste non indiqué</span>}
        </p>
      </div>
      <a
        href={contact.linkedin_url}
        target="_blank"
        rel="noopener noreferrer"
        className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-sky-400 hover:text-sky-300 px-2 py-1 rounded-md hover:bg-sky-500/10"
        title="Ouvrir le profil LinkedIn"
      >
        Profil <ExternalLink className="w-3 h-3" />
      </a>
      {onDelete && (
        <button
          onClick={() => onDelete(contact)}
          className="shrink-0 p-1.5 rounded-md text-surface-600 hover:text-red-400 hover:bg-red-500/10 opacity-0 group-hover:opacity-100 transition-opacity"
          title="Retirer ce contact (homonyme, ancien salarié…)"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

const BATCH_SIZE = 4;

export default function LinkedinContacts() {
  const { offre } = useWorkspace();
  const [status, setStatus] = useState(null);
  const [folders, setFolders] = useState([]);
  const [imports, setImports] = useState([]);
  const [category, setCategory] = usePersistentState('linkedin:category', '');
  const [importId, setImportId] = usePersistentState('linkedin:import', '');
  const [counts, setCounts] = useState({ pending: 0, total: 0 });
  const [retry, setRetry] = useState(false);

  const [companies, setCompanies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState('');
  const [onlyWithContacts, setOnlyWithContacts] = useState(false);
  const [onlyKeyRoles, setOnlyKeyRoles] = useState(false);
  const [researchingId, setResearchingId] = useState(null);

  // Recherche en masse
  const [run, setRun] = useState(null); // { total, processed, found, log: [] }
  const stopRef = useRef(false);

  const filterParams = useMemo(
    () => (importId ? { import_id: importId } : category ? { category } : {}),
    [importId, category]
  );

  // Métadonnées (dossiers / feuilles) à chaque changement d'espace
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [st, fo, im] = await Promise.all([getLinkedinStatus(), getFolders(), getImportHistory()]);
        if (!alive) return;
        setStatus(st.data);
        setFolders(fo.data || []);
        setImports(im.data || []);
        // Dossier mémorisé encore valide : on le garde (avec sa feuille)
        const names = new Set([...(fo.data || []).map(f => f.name), ...(im.data || []).map(i => i.category)]);
        setCategory(prev => {
          if (prev && names.has(prev)) return prev;
          setImportId('');
          return (fo.data || [])[0]?.name || (im.data || [])[0]?.category || '';
        });
      } catch (err) {
        if (alive) setError(err.response?.data?.error || err.message);
      }
    })();
    return () => { alive = false; };
  }, [offre]);

  const loadCounts = useCallback(async () => {
    try {
      const res = await getLinkedinPending(filterParams);
      setCounts(res.data);
    } catch (err) {
      console.error('LinkedIn pending error:', err);
    }
  }, [filterParams]);

  const loadCompanies = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getLinkedinContacts(filterParams);
      setCompanies(res.data || []);
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setLoading(false);
    }
  }, [filterParams]);

  useEffect(() => {
    if (!category && !importId) return;
    loadCounts();
    loadCompanies();
  }, [category, importId, loadCounts, loadCompanies]);

  const toSearch = retry ? counts.total : counts.pending;

  const startRun = async () => {
    if (!toSearch) return;
    if (!confirm(`Lancer la recherche LinkedIn sur ${toSearch} entreprise(s) ?\nChaque entreprise consomme 1 crédit Serper.`)) return;
    stopRef.current = false;
    const before = new Date().toISOString();
    const state = { total: toSearch, processed: 0, found: 0, log: [], error: null, finished: false };
    setRun({ ...state });
    try {
      while (!stopRef.current) {
        const res = await runLinkedinBatch({ ...filterParams, retry, before, size: BATCH_SIZE });
        const results = res.data.results || [];
        state.processed += results.length;
        state.found += results.reduce((n, r) => n + r.found, 0);
        state.log = [...results.reverse(), ...state.log].slice(0, 12);
        setRun({ ...state });
        if (res.data.done || results.length === 0) break;
      }
    } catch (err) {
      const partial = err.response?.data?.results || [];
      state.processed += partial.length;
      state.error = err.response?.data?.error || err.message;
    }
    state.finished = true;
    state.stopped = stopRef.current;
    setRun({ ...state });
    loadCounts();
    loadCompanies();
  };

  const handleResearch = async (company) => {
    setResearchingId(company.id);
    try {
      const res = await searchProspectLinkedin(company.id);
      setCompanies(prev => prev.map(c => c.id === company.id ? { ...c, linkedin_contacts: res.data.contacts } : c));
    } catch (err) {
      alert('Recherche impossible : ' + (err.response?.data?.error || err.message));
    } finally {
      setResearchingId(null);
    }
  };

  const handleDeleteContact = async (contact) => {
    setCompanies(prev => prev.map(c => ({
      ...c,
      linkedin_contacts: (c.linkedin_contacts || []).filter(x => x.id !== contact.id)
    })));
    try {
      await deleteLinkedinContact(contact.id);
    } catch (err) {
      alert('Suppression impossible : ' + (err.response?.data?.error || err.message));
      loadCompanies();
    }
  };

  const sheetsOfCategory = imports.filter(i => !category || i.category === category);
  const running = run && !run.finished;

  const visible = companies
    .map(c => ({
      ...c,
      linkedin_contacts: onlyKeyRoles ? (c.linkedin_contacts || []).filter(x => isKeyRole(x.poste)) : (c.linkedin_contacts || [])
    }))
    .filter(c => !onlyWithContacts || c.linkedin_contacts.length > 0)
    .filter(c => {
      if (!search) return true;
      const q = search.toLowerCase();
      return c.nom_entreprise?.toLowerCase().includes(q)
        || c.linkedin_contacts.some(x => `${x.nom} ${x.poste || ''}`.toLowerCase().includes(q));
    });

  const totalContacts = companies.reduce((n, c) => n + (c.linkedin_contacts?.length || 0), 0);
  const withContacts = companies.filter(c => c.linkedin_contacts?.length).length;

  return (
    <div className="max-w-5xl mx-auto space-y-6 animate-fade-in pb-12">
      <div>
        <h1 className="text-3xl font-bold text-white flex items-center gap-3">
          <UserSearch className="w-8 h-8 text-sky-400" /> Contacts LinkedIn
        </h1>
        <p className="text-surface-400 mt-1">
          Trouve les personnes qui travaillent dans chaque entreprise (recherche Google <code className="text-surface-300">site:linkedin.com/in "entreprise"</code>).
        </p>
      </div>

      {status && !status.configured && (
        <div className="flex items-start gap-2 p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-sm">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" /> {status.message}
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm">
          <AlertCircle className="w-4 h-4" /> {error}
        </div>
      )}

      {/* Sélection + lancement */}
      <section className="glass-card p-5 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={category}
            onChange={(e) => { setCategory(e.target.value); setImportId(''); }}
            disabled={running}
            className="input-field py-1.5 text-sm bg-surface-900"
          >
            {folders.map(f => <option key={f.id || f.name} value={f.name}>{f.name}</option>)}
            {!folders.length && category && <option value={category}>{category}</option>}
          </select>
          <select
            value={importId}
            onChange={(e) => setImportId(e.target.value)}
            disabled={running}
            className="input-field py-1.5 text-sm bg-surface-900"
          >
            <option value="">Toutes les feuilles</option>
            {sheetsOfCategory.map(i => <option key={i.id} value={i.id}>{i.filename}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm text-surface-300 cursor-pointer">
            <input type="checkbox" checked={retry} onChange={(e) => setRetry(e.target.checked)} disabled={running} />
            Relancer aussi les entreprises déjà cherchées
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-surface-400">
            <span className="text-white font-bold">{counts.total - counts.pending}</span> / {counts.total} entreprises déjà cherchées
            {' · '}<span className="text-white font-bold">{counts.pending}</span> restantes
          </p>
          {running ? (
            <button onClick={() => { stopRef.current = true; }} className="btn-secondary flex items-center gap-2 text-sm">
              <Square className="w-4 h-4" /> Arrêter après ce lot
            </button>
          ) : (
            <button
              onClick={startRun}
              disabled={!status?.configured || !toSearch}
              className="btn-primary flex items-center gap-2 text-sm disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Play className="w-4 h-4" /> Chercher {toSearch} entreprise{toSearch > 1 ? 's' : ''}
            </button>
          )}
        </div>

        {run && (
          <div className="space-y-2">
            <div className="h-2 rounded-full bg-surface-900 overflow-hidden">
              <div
                className="h-full bg-sky-500 transition-all"
                style={{ width: `${run.total ? Math.min(100, (run.processed / run.total) * 100) : 0}%` }}
              />
            </div>
            <p className="text-xs text-surface-400 flex items-center gap-2">
              {running && <Loader2 className="w-3 h-3 animate-spin" />}
              {run.processed} / {run.total} entreprises · {run.found} contacts trouvés
              {run.finished && !run.error && (run.stopped ? ' · arrêté' : ' · terminé')}
            </p>
            {run.error && <p className="text-xs text-rose-300">{run.error}</p>}
            {run.log.length > 0 && (
              <div className="text-xs text-surface-500 space-y-0.5 max-h-32 overflow-y-auto">
                {run.log.map((r, i) => (
                  <div key={`${r.id}-${i}`}>
                    {r.nom_entreprise} : {r.error ? <span className="text-rose-400">{r.error}</span> : `${r.found} contact${r.found > 1 ? 's' : ''}`}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Résultats */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-surface-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Entreprise, nom ou poste…"
              className="input-field pl-9 py-1.5 text-sm w-full"
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-surface-300 cursor-pointer">
            <input type="checkbox" checked={onlyWithContacts} onChange={(e) => setOnlyWithContacts(e.target.checked)} />
            Avec contacts seulement
          </label>
          <label className="flex items-center gap-2 text-sm text-surface-300 cursor-pointer">
            <input type="checkbox" checked={onlyKeyRoles} onChange={(e) => setOnlyKeyRoles(e.target.checked)} />
            Postes clés seulement
          </label>
          <span className="text-xs text-surface-500">
            {totalContacts} contacts dans {withContacts} entreprise{withContacts > 1 ? 's' : ''}
          </span>
        </div>

        {loading ? (
          <div className="py-16 flex justify-center"><Loader2 className="w-8 h-8 text-primary-500 animate-spin" /></div>
        ) : visible.length === 0 ? (
          <p className="glass-card p-8 text-center text-sm text-surface-500">
            {companies.length === 0 ? 'Aucune entreprise cherchée pour cette sélection. Lance une recherche ci-dessus.' : 'Aucun résultat pour ces filtres.'}
          </p>
        ) : (
          visible.map(c => (
            <div key={c.id} className="glass-card p-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Link to={`/prospect/${c.id}`} className="font-bold text-white hover:text-primary-400 transition-colors">
                  {c.nom_entreprise}
                </Link>
                {c.effectif && (
                  <span className="text-[10px] font-semibold text-surface-400 bg-surface-900 border border-surface-800 px-1.5 py-0.5 rounded">
                    {formatEffectif(c.effectif)} sal.
                  </span>
                )}
                <span className="text-xs text-surface-500">{c.ville || c.departement}</span>
                {c.telephone && (
                  <a href={`tel:${c.telephone}`} className="flex items-center gap-1 text-xs font-mono text-primary-400 hover:text-primary-300">
                    <Phone className="w-3 h-3" /> {c.telephone}
                  </a>
                )}
                <div className="ml-auto flex items-center gap-1">
                  <a
                    href={xrayGoogleUrl(c.nom_entreprise)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-surface-500 hover:text-white px-2 py-1 rounded-md hover:bg-surface-800"
                    title="Voir la recherche sur Google (gratuit)"
                  >
                    Google
                  </a>
                  <button
                    onClick={() => handleResearch(c)}
                    disabled={researchingId === c.id || !status?.configured}
                    className="p-1.5 rounded-md text-surface-500 hover:text-white hover:bg-surface-800 disabled:opacity-40"
                    title="Relancer la recherche pour cette entreprise (1 crédit)"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${researchingId === c.id ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>
              {c.linkedin_contacts.length === 0 ? (
                <p className="text-xs text-surface-600 mt-2">Aucun profil trouvé.</p>
              ) : (
                <div className="mt-2 divide-y divide-surface-900">
                  {[...c.linkedin_contacts]
                    .sort((a, b) => isKeyRole(b.poste) - isKeyRole(a.poste))
                    .map(contact => (
                      <ContactRow key={contact.id} contact={contact} onDelete={handleDeleteContact} />
                    ))}
                </div>
              )}
            </div>
          ))
        )}
      </section>
    </div>
  );
}
