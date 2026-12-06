import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles, Send, Loader2, AlertCircle, Trash2 } from 'lucide-react';
import { getAssistantStatus, askAssistant } from '../services/api';
import usePersistentState from '../hooks/usePersistentState';

const SUGGESTIONS = [
  "Qui je dois relancer aujourd'hui ?",
  "Quelles fiches j'ai modifiées la semaine dernière ?",
  'Qui est chaud en ce moment ?',
  "Fais-moi le point sur mon démarchage de cette semaine"
];

// Texte avec **gras** et [liens](#/prospect/12) -> éléments React (jamais de HTML brut)
function renderInline(text, keyPrefix) {
  const parts = [];
  const pattern = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*/g;
  let last = 0;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    const key = `${keyPrefix}-${match.index}`;
    if (match[3] !== undefined) {
      parts.push(<strong key={key} className="font-semibold text-white">{match[3]}</strong>);
    } else if (/^#\/prospect\/\d+$/.test(match[2])) {
      parts.push(
        <Link key={key} to={match[2].slice(1)} className="font-semibold text-primary-300 hover:text-primary-200 underline decoration-primary-500/40 underline-offset-2">
          {match[1]}
        </Link>
      );
    } else if (/^https?:\/\//.test(match[2])) {
      parts.push(
        <a key={key} href={match[2]} target="_blank" rel="noopener noreferrer" className="text-sky-400 hover:text-sky-300 underline underline-offset-2">
          {match[1]}
        </a>
      );
    } else {
      parts.push(match[1]);
    }
    last = pattern.lastIndex;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

// Mise en forme simple des réponses : titres, puces et paragraphes
function Reply({ text }) {
  const blocks = [];
  let list = null;
  String(text).split('\n').forEach((raw, i) => {
    const line = raw.trim();
    const bullet = line.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (bullet) {
      if (!list) { list = []; blocks.push({ type: 'list', items: list, key: i }); }
      list.push({ text: bullet[1], key: i });
      return;
    }
    list = null;
    if (!line) return;
    const heading = line.match(/^#{1,4}\s+(.*)$/);
    blocks.push(heading ? { type: 'heading', text: heading[1], key: i } : { type: 'p', text: line, key: i });
  });

  return (
    <div className="space-y-2.5 text-sm leading-relaxed text-surface-200">
      {blocks.map(b => {
        if (b.type === 'list') {
          return (
            <ul key={b.key} className="space-y-1.5">
              {b.items.map(it => (
                <li key={it.key} className="flex gap-2">
                  <span className="mt-2 w-1.5 h-1.5 rounded-full bg-primary-500/70 shrink-0" />
                  <span className="min-w-0">{renderInline(it.text, it.key)}</span>
                </li>
              ))}
            </ul>
          );
        }
        if (b.type === 'heading') {
          return <p key={b.key} className="font-bold text-white pt-1">{renderInline(b.text, b.key)}</p>;
        }
        return <p key={b.key}>{renderInline(b.text, b.key)}</p>;
      })}
    </div>
  );
}

export default function Assistant() {
  const [messages, setMessages] = usePersistentState('assistant:messages', []);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [status, setStatus] = useState(null);
  const bottomRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    getAssistantStatus()
      .then(res => setStatus(res.data))
      .catch(() => setStatus({ configured: true }));
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, loading]);

  const send = async (text) => {
    const question = String(text ?? input).trim();
    if (!question || loading) return;
    const next = [...messages, { role: 'user', content: question }];
    setMessages(next);
    setInput('');
    setError(null);
    setLoading(true);
    try {
      const res = await askAssistant(next.slice(-12));
      setMessages([...next, { role: 'assistant', content: res.data.reply }]);
    } catch (err) {
      setError(err.response?.data?.error || (err.code === 'ECONNABORTED'
        ? "L'IA a mis trop de temps à répondre. Réessaie avec une question plus précise."
        : err.message));
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  const notConfigured = status && !status.configured;

  return (
    <div className="max-w-4xl mx-auto flex flex-col h-[calc(100vh-5rem)]">
      <div className="flex items-start justify-between gap-4 mb-5">
        <div>
          <h1 className="text-3xl font-black text-white flex items-center gap-3">
            <Sparkles className="w-7 h-7 text-primary-400" /> Assistant
          </h1>
          <p className="text-surface-400 mt-1 text-sm">
            Pose tes questions sur ton démarchage : l'IA lit tes fiches, tes notes et ton historique. Elle ne modifie rien.
          </p>
        </div>
        {messages.length > 0 && (
          <button
            onClick={() => { setMessages([]); setError(null); }}
            className="shrink-0 inline-flex items-center gap-2 text-xs font-semibold text-surface-400 hover:text-white px-3 py-2 rounded-lg border border-surface-800 hover:border-surface-700"
          >
            <Trash2 className="w-3.5 h-3.5" /> Nouvelle discussion
          </button>
        )}
      </div>

      {notConfigured && (
        <div className="mb-4 flex items-start gap-3 p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-200 text-sm">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <span>{status.message}</span>
        </div>
      )}

      <div className="flex-1 overflow-y-auto rounded-2xl border border-surface-900 bg-surface-900/30 p-5 space-y-4">
        {messages.length === 0 && !loading && (
          <div className="h-full flex flex-col items-center justify-center text-center gap-5">
            <p className="text-surface-400 text-sm">Par exemple :</p>
            <div className="flex flex-wrap justify-center gap-2 max-w-2xl">
              {SUGGESTIONS.map(s => (
                <button
                  key={s}
                  onClick={() => send(s)}
                  disabled={notConfigured}
                  className="text-sm text-surface-200 px-4 py-2 rounded-full border border-surface-800 bg-surface-900 hover:border-primary-500/50 hover:text-white disabled:opacity-40"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, i) => (m.role === 'user' ? (
          <div key={i} className="flex justify-end">
            <div className="max-w-[80%] rounded-2xl rounded-br-md bg-primary-500/15 border border-primary-500/30 px-4 py-2.5 text-sm text-white whitespace-pre-wrap">
              {m.content}
            </div>
          </div>
        ) : (
          <div key={i} className="flex justify-start">
            <div className="max-w-[90%] rounded-2xl rounded-bl-md bg-surface-900 border border-surface-800 px-4 py-3">
              <Reply text={m.content} />
            </div>
          </div>
        )))}

        {loading && (
          <div className="flex items-center gap-2 text-sm text-surface-400">
            <Loader2 className="w-4 h-4 animate-spin" /> Je regarde dans tes fiches… (jusqu'à 30 secondes)
          </div>
        )}

        {error && (
          <div className="flex items-start gap-3 p-3 rounded-xl border border-red-500/30 bg-red-500/10 text-red-200 text-sm">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="mt-4 flex items-end gap-3">
        <textarea
          ref={inputRef}
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          rows={2}
          autoFocus
          disabled={notConfigured}
          placeholder="Pose ta question… (Entrée pour envoyer)"
          className="flex-1 resize-none rounded-xl bg-surface-900 border border-surface-800 focus:border-primary-500 outline-none px-4 py-3 text-sm text-white placeholder:text-surface-500 disabled:opacity-50"
        />
        <button
          onClick={() => send()}
          disabled={loading || !input.trim() || notConfigured}
          className="h-[52px] px-5 rounded-xl bg-primary-500 hover:bg-primary-400 disabled:opacity-40 disabled:hover:bg-primary-500 text-white font-semibold inline-flex items-center gap-2"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Envoyer
        </button>
      </div>
    </div>
  );
}
