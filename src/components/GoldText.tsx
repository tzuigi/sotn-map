import { useMemo } from 'react';
import { useData } from '../data/DataContext';

// Renders prose with in-game names (items, spells, enemies, and the
// Form of Bat/Wolf transformations) in gold and spelled exactly as the
// tracker names them, so e.g. "Steel Helm" in a description displays as
// the item's canonical "Steel helm" and reads as a game term, not plain
// English. Multi-word names match case-insensitively (then display in
// canonical case); single-word names match only in exact case, so
// ordinary lowercase words ("a turkey", "the clock") are left alone.

// 'Axe Knight' covers the generic enemy name (canonical entries carry
// a "(Green)"/"(Blue)" suffix) so prose doesn't gold only the word Axe.
const ALIASES = ['Form of Bat', 'Form of Wolf', 'Axe Knight'];

// Names that must not match inside a longer proper name, or where the
// word is ordinary English in context: "Clock Tower" (place), "Death
// Wing/Skip" (place/glitch, not the enemy), and the verb "Cross from/
// through/..." (not the Cross subweapon). Legit item uses survive:
// "the Clock sub-weapon", "Cross subweapon damage...".
const LOOKAHEAD_EXCLUSIONS: Record<string, string> = {
  Clock: '(?!\\s[Tt]ower)',
  Cross: '(?!\\s+(?:from|through|into|over|across|to)\\b)',
  Death: '(?!\\s(?:[Ww]ing|Skip))',
};

interface TermIndex {
  exact: RegExp;
  loose: RegExp;
  canon: Map<string, string>;
}

let cache: { sig: number; index: TermIndex } | null = null;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function alternation(terms: string[]): string {
  return terms
    .map((t) => escapeRegExp(t) + (LOOKAHEAD_EXCLUSIONS[t] ?? ''))
    .join('|');
}

function buildIndex(names: string[]): TermIndex {
  const byLower = new Map<string, string>();
  for (const n of names) {
    const key = n.toLowerCase();
    if (key && !byLower.has(key)) byLower.set(key, n);
  }
  const all = [...byLower.values()];
  const byLenDesc = [...all].sort((a, b) => b.length - a.length);
  const looseTerms = byLenDesc.filter(
    (t) => t.includes(' ') || /^[A-Z0-9]+$/.test(t) || /\d/.test(t),
  );
  const exact = new RegExp(`(?<![A-Za-z0-9])(${alternation(byLenDesc)})(?![A-Za-z0-9])`, 'g');
  const loose = new RegExp(`(?<![A-Za-z0-9])(${alternation(looseTerms)})(?![A-Za-z0-9])`, 'gi');
  return { exact, loose, canon: byLower };
}

type Segment = { kind: 'text' | 'term'; value: string };

function splitByRegex(text: string, re: RegExp, canon: Map<string, string>): Segment[] {
  const out: Segment[] = [];
  re.lastIndex = 0;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push({ kind: 'text', value: text.slice(last, m.index) });
    out.push({ kind: 'term', value: canon.get(m[0].toLowerCase()) ?? m[0] });
    last = m.index + m[0].length;
    if (m[0].length === 0) re.lastIndex++;
  }
  if (last < text.length) out.push({ kind: 'text', value: text.slice(last) });
  return out;
}

export const GoldText: React.FC<{ text: string }> = ({ text }) => {
  const data = useData();
  const index = useMemo(() => {
    const sig = data.items.length * 100000 + data.enemies.length * 100 + data.spells.length;
    if (!cache || cache.sig !== sig) {
      const names = [
        ...data.items.map((i) => i.name),
        ...data.spells.map((s) => s.name),
        ...data.enemies.map((e) => e.name),
        ...ALIASES,
      ];
      cache = { sig, index: buildIndex(names) };
    }
    return cache.index;
  }, [data.items, data.enemies, data.spells]);

  if (!text) return null;

  const segments: Segment[] = [];
  for (const seg of splitByRegex(text, index.loose, index.canon)) {
    if (seg.kind === 'term') {
      segments.push(seg);
    } else {
      segments.push(...splitByRegex(seg.value, index.exact, index.canon));
    }
  }

  return (
    <>
      {segments.map((seg, i) =>
        seg.kind === 'term' ? (
          <span key={i} className="gold-term">
            {seg.value}
          </span>
        ) : (
          <span key={i}>{seg.value}</span>
        ),
      )}
    </>
  );
};
