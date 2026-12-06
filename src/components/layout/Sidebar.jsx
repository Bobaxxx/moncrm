import { useState } from 'react';
import { NavLink, Link, useNavigate } from 'react-router-dom';
import AddProspectModal from '../database/AddProspectModal';
import { 
  Database, 
  LayoutDashboard, 
  ListTodo,
  Upload, 
  MessageSquare, 
  Calendar, 
  Settings,
  ChevronRight,
  Plus,
  TrendingUp,
  LogOut,
  User,
  ShieldCheck,
  FileText,
  Star,
  Package,
  PhoneCall,
  ClipboardList,
  Globe,
  Boxes,
  HardHat,
  UserSearch,
  Sparkles
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/useWorkspace';

const WORKSPACES = [
  { value: 'site_web', label: 'Site web', icon: Globe },
  { value: 'saas', label: 'SaaS', icon: Boxes },
  { value: 'appconduc', label: 'AppConduc', icon: HardHat }
];

const WORKSPACE_ACTIVE = {
  site_web: 'bg-primary-500/15 text-primary-300 border border-primary-500/30',
  saas: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30',
  appconduc: 'bg-violet-500/15 text-violet-300 border border-violet-500/30'
};

const getNavItems = (isSaas) => [
  { path: '/dashboard', icon: LayoutDashboard, label: 'Tableau de bord', desc: 'Vue d\'ensemble' },
  { path: '/assistant', icon: Sparkles, label: 'Assistant', desc: 'Questions sur ton démarchage' },
  { path: '/todo', icon: ListTodo, label: 'Tâches du jour', desc: 'Ma liste quotidienne' },
  { path: '/calls', icon: PhoneCall, label: 'Appels', desc: 'Prospection téléphonique' },
  { path: '/call-session', icon: ClipboardList, label: 'Bilan de session', desc: 'Notes & rappels à faire' },
  { path: '/database', icon: Database, label: 'Base de données', desc: 'Gestion des prospects' },
  { path: '/linkedin', icon: UserSearch, label: 'Contacts LinkedIn', desc: 'Qui appeler dans chaque entreprise' },
  { path: '/pipeline', icon: TrendingUp, label: 'Pipeline', desc: isSaas ? 'Du dépôt à l\'abonnement' : 'Suivi des ventes' },
  { path: '/clients', icon: Star, label: isSaas ? 'Abonnés' : 'Clients Signés', desc: isSaas ? 'Abonnements & MRR' : 'Contrats & Facturation' },
  { path: '/analytics', icon: FileText, label: 'Bilan de jour', desc: 'Analyses & KPI' },
  { path: '/calls-analytics', icon: PhoneCall, label: 'Bilan des Appels', desc: 'Analyses des Appels' },
  { path: '/import', icon: Upload, label: 'Importation', desc: 'Ajouter des fichiers' },
  { path: '/billing', icon: FileText, label: 'Facturation', desc: 'Factures & Devis' },
  { path: '/products', icon: Package, label: 'Produits', desc: 'Catalogue & Tarifs' },
  { path: '/planning', icon: Calendar, label: 'Planning', desc: 'Tâches & Rappels' },
];

export default function Sidebar() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [showAddModal, setShowAddModal] = useState(false);
  const { offre, setOffre, isSaas } = useWorkspace();
  const navItems = getNavItems(isSaas);

  const handleSignOut = async () => {
    await signOut();
    navigate('/login');
  };

  return (
    <>
    <aside className="w-72 bg-surface-950 border-r border-surface-900 flex flex-col h-screen sticky top-0 animate-slide-in-left">
      {/* Brand */}
      <div className="p-8 pb-4">
        <Link to="/" className="flex items-center gap-3 group">
          <div className="w-10 h-10 bg-primary-500 rounded-2xl flex items-center justify-center shadow-lg shadow-primary-500/30 group-hover:scale-105 transition-transform">
            <ShieldCheck className="w-6 h-6 text-white" />
          </div>
          <span className="text-xl font-bold tracking-tight text-white group-hover:text-primary-400 transition-colors">MonCRM</span>
        </Link>
      </div>

      {/* Sélecteur d'espace */}
      <div className="px-6 pt-2">
        <p className="text-[10px] uppercase font-bold text-surface-600 tracking-widest mb-2 ml-1">Espace</p>
        <div className="grid grid-cols-3 gap-1 p-1 bg-surface-900/60 border border-surface-800/60 rounded-2xl" role="tablist" aria-label="Espace de travail">
          {WORKSPACES.map(({ value, label, icon: Icon }) => {
            const active = offre === value;
            return (
              <button
                key={value}
                role="tab"
                aria-selected={active}
                onClick={() => !active && setOffre(value)}
                className={`flex items-center justify-center gap-1.5 py-2 px-1 rounded-xl text-[11px] font-bold transition-all
                  ${active
                    ? WORKSPACE_ACTIVE[value]
                    : 'text-surface-500 hover:text-surface-200 border border-transparent'}`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="px-6 py-4 mb-4">
        <button
          onClick={() => setShowAddModal(true)}
          className="w-full btn-primary py-3 rounded-2xl flex items-center justify-center gap-2 group shadow-xl shadow-primary-500/10"
        >
          <Plus className="w-4 h-4 group-hover:rotate-90 transition-transform" />
          <span className="text-xs font-bold uppercase tracking-wider">Nouveau Prospect</span>
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-4 space-y-1 mt-2 overflow-y-auto no-scrollbar">
        {navItems.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            className={({ isActive }) => `
              flex flex-col p-4 rounded-2xl transition-all duration-300 group relative
              ${isActive 
                ? 'bg-primary-500/10 border-primary-500/20 text-white' 
                : 'text-surface-500 hover:text-surface-200 hover:bg-surface-900/50'
              }
            `}
          >
            {({ isActive }) => (
              <>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <item.icon className={`w-5 h-5 transition-transform group-hover:scale-110 ${isActive ? 'text-primary-400' : ''}`} />
                    <span className="text-sm font-semibold">{item.label}</span>
                  </div>
                  {isActive && <ChevronRight className="w-4 h-4 text-primary-500" />}
                </div>
                <span className={`text-[10px] mt-1 ml-8 transition-colors ${isActive ? 'text-primary-500/60' : 'text-surface-700'}`}>
                  {item.desc}
                </span>
                {isActive && (
                  <div className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-6 bg-primary-500 rounded-r-full shadow-[2px_0_8px_rgba(59,130,246,0.5)]" />
                )}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      {/* User Footer */}
      <div className="p-4 mt-auto">
        <div className="glass-card p-4 border-surface-800/40 bg-surface-900/30 overflow-hidden group">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-xl bg-surface-800 border border-surface-700/50 flex items-center justify-center text-primary-400 group-hover:bg-primary-500/10 transition-colors">
              <User className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-[10px] uppercase font-bold text-surface-500 tracking-widest">{user?.email === 'jules43700@gmail.com' ? 'Admin' : 'Utilisateur'}</p>
              <p className="text-xs font-semibold text-surface-200 truncate">{user?.email}</p>
            </div>
          </div>
          
          <button 
            onClick={handleSignOut}
            className="w-full flex items-center justify-between p-2 rounded-xl text-surface-600 hover:text-red-400 hover:bg-red-500/10 transition-all font-bold text-[10px] uppercase"
          >
            Se déconnecter
            <LogOut className="w-3 h-3" />
          </button>
        </div>
      </div>
    </aside>

    <AddProspectModal
      isOpen={showAddModal}
      onClose={() => setShowAddModal(false)}
      onRefresh={() => {}}
    />
    </>
  );
}
