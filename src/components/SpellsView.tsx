import React, { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useData } from '../data/DataContext';
import { ItemIcon } from './ItemIcon';
import { GoldText } from './GoldText';
import type { SpellEntry } from '../types';

interface SpellsViewProps {
  initialSearch?: string;
}

type SpellCharacter = 'alucard' | 'maria';

/**
 * Reference-only table of SotN spells (inputs / MP / effects / acquisition)
 * for Alucard and Maria Renard, sourced from Gamer Corner (GC), the
 * Castlevania Wiki, and the SotN Ultimate 1.5 mod source. Alucard spells are
 * already tracked as Spell-category items in ItemsView, so rows here have
 * no checked toggle. Maria rows carry version pills (Saturn / PSP): the
 * Saturn Maria casts MP spells, while the PSP (DXC) Maria uses the same
 * beasts as Heart-cost sub-weapons with Item Crashes.
 */
export const SpellsView: React.FC<SpellsViewProps> = ({ initialSearch = '' }) => {
  const { spells: SPELLS } = useData();
  const [query, setQuery] = useState(initialSearch);
  const [character, setCharacter] = useState<SpellCharacter>('alucard');

  useEffect(() => {
    if (initialSearch) setQuery(initialSearch);
  }, [initialSearch]);

  const byCharacter = useMemo(
    () =>
      SPELLS.filter(
        (s) => (s.character ?? 'alucard') === character
      ),
    [character, SPELLS]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return byCharacter;
    return byCharacter.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.input.toLowerCase().includes(q) ||
        s.inputPlain.toLowerCase().includes(q) ||
        s.effect.toLowerCase().includes(q) ||
        s.obtainedFrom.toLowerCase().includes(q) ||
        s.notes.toLowerCase().includes(q)
    );
  }, [query, byCharacter]);

  const characterLabel = character === 'maria' ? "Maria Renard" : 'Alucard';
  const mGuidance =
    character === 'alucard'
      ? 'Inputs are shown facing right — mirror them when facing left. Buying a Magic Scroll is not ' +
        'required: entering the input casts the spell and records it in the Spells menu. ' +
        '* Summon Vines requires the Woodland Shield (Venus Man Trap rare drop) paired with the Shield Rod ' +
        'or Mablung Sword — a Saturn spell, also working in SotN Ultimate 1.5 on both balances.'
      : 'Inputs are shown facing right — mirror them when facing left. Saturn Maria casts MP spells known ' +
        'from the start (no scrolls, no shop). PSP Maria has no MP spells: the same beasts are sub-weapons ' +
        'costing Hearts, with Item Crashes via ↑ + Sub-Weapon attack. SotN Ultimate 1.5 includes both Marias ' +
        'as playable characters — use the version pills to tell them apart.';

  return (
    <div className="db-view spells-view">
      <div className="db-toolbar">
        <div className="search-input-wrap">
          <Search size={14} style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            placeholder="Search spells, inputs, effects, or where to learn them..." inputMode="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="segmented" role="tablist" aria-label="Spell caster">
          <button
            type="button"
            role="tab"
            aria-selected={character === 'alucard'}
            className={character === 'alucard' ? 'active' : ''}
            onClick={() => setCharacter('alucard')}
          >
            Alucard
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={character === 'maria'}
            className={character === 'maria' ? 'active' : ''}
            onClick={() => setCharacter('maria')}
          >
            Maria
          </button>
        </div>
        <span className="spells-count" style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>
          Showing {filtered.length} / {byCharacter.length} spells
        </span>
      </div>

      <div className="table-scroll">
        <table className="data-grid spells-table">
          <thead>
            <tr>
              <th>Spell</th>
              <th>Input</th>
              <th>MP</th>
              <th>Effect</th>
              <th>Obtained from</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((spell: SpellEntry) => (
              <tr key={spell.id}>
                <td>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 7,
                      fontWeight: 700,
                      color: 'var(--text-primary)',
                    }}
                  >
                    <ItemIcon category="Spell" itemId={spell.id} size={24} />
                    {spell.name}
                    {spell.asterisk && (
                      <span className="spells-asterisk" aria-label="Requires Woodland Shield combo">
                        *
                      </span>
                    )}
                  </span>
                  {(spell.versions?.length ?? 0) > 0 && (
                    <div className="spells-version-pills">
                      {spell.versions!.includes('saturn') && (
                        <span className="badge-saturn">Saturn</span>
                      )}
                      {spell.versions!.includes('psp') && (
                        <span className="badge-psp">PSP</span>
                      )}
                    </div>
                  )}
                  {spell.notes && (
                    <div className="spells-notes">
                      <GoldText text={spell.notes} />
                    </div>
                  )}
                </td>
                <td className="spells-input-cell">
                  {spell.input ? (
                    <>
                      <div className="spells-input" title={spell.inputPlain || undefined}>
                        {spell.input}
                      </div>
                      {spell.inputPlain && spell.inputPlain !== spell.input && (
                        <div className="spells-input-plain">{spell.inputPlain}</div>
                      )}
                    </>
                  ) : (
                    <span style={{ color: 'var(--text-muted)' }}>—</span>
                  )}
                </td>
                <td>
                  {spell.mp !== null && spell.mp !== undefined ? (
                    <span className="badge badge-cyan spells-mp">{spell.mp} MP</span>
                  ) : (
                    <span style={{ color: 'var(--text-muted)' }}>—</span>
                  )}
                </td>
                <td style={{ maxWidth: 320 }}>
                  {spell.effect ? (
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      <GoldText text={spell.effect} />
                    </span>
                  ) : (
                    <span style={{ color: 'var(--text-muted)' }}>—</span>
                  )}
                </td>
                <td style={{ maxWidth: 320 }}>
                  {spell.obtainedFrom ? (
                    <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      <GoldText text={spell.obtainedFrom} />
                    </span>
                  ) : (
                    <span style={{ color: 'var(--text-muted)' }}>—</span>
                  )}
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={5} style={{ color: 'var(--text-muted)', padding: '16px 10px' }}>
                  No {characterLabel} spells match “{query}”.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="spells-footnote">{mGuidance}</p>
    </div>
  );
};
