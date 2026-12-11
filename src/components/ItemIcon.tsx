import type { ComponentType } from 'react';
import {
  Coins,
  Crosshair,
  Gem,
  Heart,
  Package,
  ScrollText,
  Shield,
  Sparkles,
  Swords,
} from 'lucide-react';
import { useData } from '../data/DataContext';

type IconComponent = ComponentType<{ size?: number; className?: string }>;

const ICONS: Record<string, IconComponent> = {
  Relic: Sparkles,
  Weapon: Swords,
  Armor: Shield,
  Item: Package,
  Enhancement: Heart,
  Subweapon: Crosshair,
  Spell: ScrollText,
  Money: Coins,
};

const urlCache = new Map<string, string>();

function spriteUrl(file: string): string {
  const cached = urlCache.get(file);
  if (cached) return cached;
  const url = new URL(`${import.meta.env.BASE_URL}items/${file}`, document.baseURI).href;
  urlCache.set(file, url);
  return url;
}

/**
 * Renders the item's in-game sprite when one is available, otherwise a
 * category glyph. `size` is the box size in CSS pixels.
 */
export function ItemIcon({
  category,
  itemId,
  size = 14,
  className,
}: {
  category: string;
  itemId?: string;
  size?: number;
  className?: string;
}) {
  const { itemIcons } = useData();
  const file = itemId ? itemIcons[itemId] : undefined;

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
        className={className ? `item-sprite ${className}` : 'item-sprite'}
        style={{ width: size, height: size }}
      />
    );
  }

  const Icon = ICONS[category] ?? Gem;
  return <Icon size={Math.max(12, Math.round(size * 0.75))} />;
}
