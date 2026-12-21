import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '../lib/api';
import { useT } from '../lib/i18n';

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
  chips?: string[];
  undoId?: number;
  undone?: boolean;
  draft?: boolean;
}

interface Props {
  placeholder: string;
  configured: boolean | null;
  /** returns assistant text + chips; the caller applies actions and returns an undo id */
  onSend: (history: ChatTurn[]) => Promise<{ text: string; chips: string[]; undoId?: number; draft?: boolean }>;
  onUndo?: (undoId: number) => void;
  renderDraft?: (turn: ChatTurn, index: number) => ReactNode;
  header?: ReactNode;
  turns: ChatTurn[];
  setTurns: (fn: (t: ChatTurn[]) => ChatTurn[]) => void;
}

export function AiChat({ placeholder, configured, onSend, onUndo, renderDraft, header, turns, setTurns }: Props) {
  const { t } = useT();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Braces matter: newer browsers return a Promise from scrollIntoView, which React would treat as a cleanup.
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns.length, busy]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const msg = text.trim();
    if (!msg || busy) return;
    const history: ChatTurn[] = [...turns, { role: 'user', content: msg }];
    setTurns(() => history);
    setText('');
    setBusy(true);
    try {
      const r = await onSend(history);
      setTurns((cur) => [...cur, { role: 'assistant', content: r.text || '✓', chips: r.chips, undoId: r.undoId, draft: r.draft }]);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : '';
      const m =
        code === 'ai_not_configured'
          ? t('aiNotConfigured')
          : code === 'ai_rate_limited' || code === 'ai_busy'
            ? t('aiRateLimited')
            : code === 'ai_daily_limit'
              ? t('aiDailyLimit')
              : code === 'project_approved'
                ? t('aiProjectApproved')
                : t('aiUnavailable');
      setTurns((cur) => [...cur, { role: 'assistant', content: m }]);
    } finally {
      setBusy(false);
    }
  }

  if (configured === false) {
    return <div className="rounded-xl bg-stone-100 p-4 text-center text-sm text-stone-600">{t('aiNotConfigured')}</div>;
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {header}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto py-2">
        {turns.map((turn, i) => (
          <div key={i} className={turn.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
            <div className={`max-w-[88%] rounded-2xl px-3 py-2 text-sm ${turn.role === 'user' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-900'}`}>
              <div className="whitespace-pre-wrap">{turn.content}</div>
              {turn.chips && turn.chips.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {turn.chips.map((c, k) => (
                    <span key={k} className={`chip bg-white ring-1 ring-stone-200 ${turn.undone ? 'line-through opacity-60' : ''}`}>
                      {c}
                    </span>
                  ))}
                  {turn.undoId !== undefined && onUndo && !turn.undone && !turn.draft && (
                    <button
                      type="button"
                      className="chip bg-amber-100 text-amber-900 hover:bg-amber-200"
                      onClick={() => {
                        onUndo(turn.undoId!);
                        setTurns((cur) => cur.map((x, j) => (j === i ? { ...x, undone: true } : x)));
                      }}
                    >
                      ↶ {t('undo')}
                    </button>
                  )}
                  {turn.undone && <span className="chip">{t('undone')}</span>}
                </div>
              )}
              {turn.draft && renderDraft?.(turn, i)}
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex justify-start">
            <div className="rounded-2xl bg-stone-100 px-3 py-2 text-sm text-stone-500">
              <span className="inline-flex gap-1">
                <span className="animate-bounce">•</span>
                <span className="animate-bounce [animation-delay:120ms]">•</span>
                <span className="animate-bounce [animation-delay:240ms]">•</span>
              </span>
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>
      <form onSubmit={submit} className="flex gap-2 border-t border-stone-200 pt-2">
        <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} disabled={busy} />
        <button className="btn-primary" disabled={busy || !text.trim()}>
          {t('send')}
        </button>
      </form>
    </div>
  );
}
