import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  Library,
  Map as MapIcon,
  MapPin,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { useData } from '../data/DataContext';
import { EnemyIcon } from './EnemyIcon';
import { ItemIcon } from './ItemIcon';
import { buildSearchIndex, runSearch, type SearchEntry, type SearchKind } from '../utils/search';

interface SearchOverlayProps {
  open: boolean;
  isMobile: boolean;
  onClose: () => void;
  onPick: (entry: SearchEntry) => void;
  onOpenCodex: () => void;
}

const KIND_LABEL: Record<SearchKind, string> = {
  room: 'Rooms',
  area: 'Areas',
  enemy: 'Bestiary',
  item: 'Items & Relics',
};

const KIND_ORDER: SearchKind[] = ['room', 'area', 'enemy', 'item'];

const KIND_ICON = {
  room: MapPin,
  area: MapIcon,
  enemy: MapPin,
  item: MapPin,
};

export function SearchOverlay({
  open,
  isMobile,
  onClose,
  onPick,
  onOpenCodex,
}: SearchOverlayProps) {
  const data = useData();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const index = useMemo(() => buildSearchIndex(data), [data]);
  const results = useMemo(() => runSearch(index, query), [index, query]);

  const groups = useMemo(() => {
    // Groups are ordered by their best-ranked entry (results come back
    // tier-sorted from runSearch), so name matches lead and related
    // results follow, whichever kind they are.
    const byKind = new Map<SearchKind, SearchEntry[]>();
    const order: SearchKind[] = [];
    for (const result of results) {
      const list = byKind.get(result.kind);
      if (list) list.push(result);
      else {
        byKind.set(result.kind, [result]);
        order.push(result.kind);
      }
    }
    const rest = KIND_ORDER.filter((kind) => byKind.has(kind) && !order.includes(kind));
    return [...order, ...rest].map((kind) => ({
      kind,
      entries: byKind.get(kind) ?? [],
    }));
  }, [results]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const timer = window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className={`search-overlay${isMobile ? ' is-mobile' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Global search"
      onClick={onClose}
    >
      <div className="search-panel" onClick={(event) => event.stopPropagation()}>
        <div className="search-input-row">
          <Search size={20} className="search-leading" />
          <input
            ref={inputRef}
            type="text"
            inputMode="search"
            enterKeyHint="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Room, enemy, or item…"
            aria-label="Search the castle database"
          />
          <button type="button" className="icon-btn" aria-label="Close search" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="search-results">
          {query.trim() === '' ? (
            <div className="search-empty">
              <Sparkles size={22} />
              <p>Search every room, enemy, and item in the 211.8% castle.</p>
              <div className="search-suggestions">
                {['Underground Garden', 'Skeleton Leader', 'Alucard Spear', 'Potion'].map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => setQuery(suggestion)}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : groups.length === 0 ? (
            <div className="search-empty">
              <p>No matches for “{query.trim()}”.</p>
            </div>
          ) : (
            groups.map(({ kind, entries }) => {
              const FallbackIcon = KIND_ICON[kind];
              return (
                <div key={kind} className="search-group">
                  <div className="search-group-title">{KIND_LABEL[kind]}</div>
                  {entries.map((entry) => (
                    <button
                      key={`${entry.kind}-${entry.id}`}
                      type="button"
                      className="search-result"
                      onClick={() => onPick(entry)}
                    >
                      {entry.kind === 'enemy' && entry.enemyId ? (
                        <EnemyIcon
                          enemyId={entry.enemyId}
                          size={24}
                          boss={data.enemyById.get(entry.enemyId)?.isBoss}
                        />
                      ) : entry.kind === 'item' && entry.itemId ? (
                        <ItemIcon
                          category={data.itemById.get(entry.itemId)?.category ?? 'Item'}
                          itemId={entry.itemId}
                          size={24}
                        />
                      ) : entry.kind === 'area' && entry.areaId ? (
                        <span
                          className="search-area-dot"
                          style={{ background: data.areaById.get(entry.areaId)?.color ?? '#64748b' }}
                          aria-hidden="true"
                        />
                      ) : (
                        <FallbackIcon size={18} className="search-result-icon" />
                      )}
                      <span className="search-result-main">
                        <strong>{entry.label}</strong>
                        <small>{entry.sub}</small>
                      </span>
                      <ChevronRight size={17} className="search-result-chevron" />
                    </button>
                  ))}
                </div>
              );
            })
          )}
        </div>

        <button type="button" className="search-codex-link" onClick={onOpenCodex}>
          <Library size={17} />
          Browse the full codex
        </button>
      </div>
    </div>
  );
}
