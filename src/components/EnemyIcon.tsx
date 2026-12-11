import { Skull } from 'lucide-react';
import { useData } from '../data/DataContext';

const urlCache = new Map<string, string>();

function spriteUrl(file: string): string {
  const cached = urlCache.get(file);
  if (cached) return cached;
  const url = new URL(`${import.meta.env.BASE_URL}enemies/${file}`, document.baseURI).href;
  urlCache.set(file, url);
  return url;
}

/**
 * In-game enemy sprite when the sprite pack has one, otherwise a skull glyph.
 * Pass `boss` to tint the fallback like the old boss marker.
 */
export function EnemyIcon({
  enemyId,
  size = 18,
  boss = false,
  className,
}: {
  enemyId?: string;
  size?: number;
  boss?: boolean;
  className?: string;
}) {
  const { enemyIcons } = useData();
  const file = enemyId ? enemyIcons[enemyId] : undefined;

  if (file) {
    return (
      <img
        src={spriteUrl(file)}
        alt=""
        aria-hidden="true"
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        className={className ? `enemy-sprite ${className}` : 'enemy-sprite'}
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <Skull
      size={Math.max(12, Math.round(size * 0.85))}
      style={{ color: boss ? '#ef4444' : '#f87171', flexShrink: 0 }}
    />
  );
}
