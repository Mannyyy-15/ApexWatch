import { useState } from 'react';
import { KeyRound, ExternalLink, Check, Loader2 } from 'lucide-react';
import { saveTmdbCredential } from '../utils/tmdb';

const isValid = (value) => /^[0-9a-f]{32}$/i.test(value) || value.startsWith('eyJ');

/**
 * Shown only when no TMDB key is configured. Without one the entire catalog is
 * empty, which is indistinguishable from "the app is broken" — so ask for it
 * once, explain where to get it, and never show a blank home screen again.
 */
export function TmdbSetup() {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = (e) => {
    e.preventDefault();
    const clean = value.trim();
    if (!isValid(clean)) {
      setError('That does not look like a TMDB key. Paste the 32-character API Key or the long token starting with "eyJ".');
      return;
    }
    setError('');
    setSaving(true);
    saveTmdbCredential(clean);
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-bg-base px-5">
      <div className="w-full max-w-md rounded-3xl border border-glass-border bg-bg-surface p-7">
        <div className="w-12 h-12 rounded-2xl bg-accent/10 border border-accent/30 flex items-center justify-center text-accent mb-5">
          <KeyRound size={22} />
        </div>

        <h1 className="text-2xl font-black tracking-tight text-white">Connect the catalog</h1>
        <p className="mt-2 text-sm leading-relaxed text-white/55">
          ApexWatch reads titles and trailers from TMDB. It needs one free key — this takes about a
          minute and unlocks everything.
        </p>

        <ol className="mt-5 space-y-2 text-xs text-white/60">
          <li>1. Open the TMDB API settings page and sign in (free).</li>
          <li>2. Copy the <strong className="text-white">API Key (v3 auth)</strong> or the <strong className="text-white">API Read Access Token</strong>.</li>
          <li>3. Paste it below.</li>
        </ol>

        <a
          href="https://www.themoviedb.org/settings/api"
          target="_blank"
          rel="noreferrer"
          className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-accent hover:text-accent-hover"
        >
          themoviedb.org/settings/api <ExternalLink size={12} />
        </a>

        <form onSubmit={submit} className="mt-5 space-y-3">
          <input
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Paste API key or read token"
            autoComplete="off"
            spellCheck={false}
            className="w-full rounded-xl bg-black/40 border border-white/10 px-4 py-3 text-sm text-white placeholder:text-white/25 outline-none focus:border-accent/60"
          />
          {error && <p className="text-xs text-red-400 leading-relaxed">{error}</p>}
          <button
            type="submit"
            disabled={saving || !value.trim()}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-black uppercase tracking-wider text-white transition-colors hover:bg-accent-hover disabled:opacity-40"
          >
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
            {saving ? 'Saving…' : 'Save and start'}
          </button>
        </form>

        <p className="mt-4 text-[11px] leading-relaxed text-white/35">
          Stored only in this browser. For a build, put it in <code className="text-white/55">.env.local</code> as{' '}
          <code className="text-white/55">VITE_TMDB_API_KEY</code>.
        </p>
      </div>
    </div>
  );
}
