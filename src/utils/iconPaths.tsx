import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { ComponentType } from 'react';
import { CircleChevronRight, Glasses, Hammer } from 'lucide-react';

type IconComponent = ComponentType<{ size?: number; strokeWidth?: number }>;

const cache = new Map<string, Path2D[]>();

/**
 * Renders a Lucide icon once into a detached node and converts its shapes to
 * Path2D objects, so the canvas can stroke the very same icon the DOM uses.
 */
export function iconPaths(key: string, Icon: IconComponent): Path2D[] {
  const cached = cache.get(key);
  if (cached) return cached;

  const host = document.createElement('div');
  const root = createRoot(host);
  flushSync(() => root.render(<Icon size={24} strokeWidth={2} />));

  const paths: Path2D[] = [];
  const svg = host.querySelector('svg');
  if (svg) {
    for (const node of Array.from(svg.children)) {
      const tag = node.tagName.toLowerCase();
      const path = new Path2D();
      if (tag === 'path') {
        const d = node.getAttribute('d');
        if (d) paths.push(new Path2D(d));
        continue;
      }
      if (tag === 'circle') {
        const cx = Number(node.getAttribute('cx') ?? 0);
        const cy = Number(node.getAttribute('cy') ?? 0);
        const r = Number(node.getAttribute('r') ?? 0);
        path.arc(cx, cy, r, 0, Math.PI * 2);
      } else if (tag === 'rect') {
        path.rect(
          Number(node.getAttribute('x') ?? 0),
          Number(node.getAttribute('y') ?? 0),
          Number(node.getAttribute('width') ?? 0),
          Number(node.getAttribute('height') ?? 0)
        );
      } else if (tag === 'line') {
        path.moveTo(Number(node.getAttribute('x1') ?? 0), Number(node.getAttribute('y1') ?? 0));
        path.lineTo(Number(node.getAttribute('x2') ?? 0), Number(node.getAttribute('y2') ?? 0));
      } else if (tag === 'polyline' || tag === 'polygon') {
        const points = (node.getAttribute('points') ?? '')
          .trim()
          .split(/[\s,]+/)
          .map(Number);
        for (let i = 0; i + 1 < points.length; i += 2) {
          if (i === 0) path.moveTo(points[i], points[i + 1]);
          else path.lineTo(points[i], points[i + 1]);
        }
        if (tag === 'polygon') path.closePath();
      } else {
        continue;
      }
      paths.push(path);
    }
  }

  root.unmount();
  cache.set(key, paths);
  return paths;
}

/** Strokes a 24x24 icon centred on (x, y) with the given box size. */
export function strokeIcon(
  ctx: CanvasRenderingContext2D,
  paths: Path2D[],
  x: number,
  y: number,
  size: number,
  color: string,
  lineWidth = 2,
  angle = 0,
  halo = 0
) {
  if (paths.length === 0) return;
  ctx.save();
  ctx.translate(x, y);
  if (angle !== 0) ctx.rotate(angle);
  ctx.scale(size / 24, size / 24);
  ctx.translate(-12, -12);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (halo > 0) {
    // White outline hugging each stroke of the element itself.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.lineWidth = lineWidth + halo;
    for (const path of paths) ctx.stroke(path);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  for (const path of paths) ctx.stroke(path);
  ctx.restore();
}

export function breakableIcon(): Path2D[] {
  return iconPaths('hammer', Hammer);
}

/** Lucide circle-chevron pointing right; rotate on the canvas per direction. */
export function progressionIcon(): Path2D[] {
  return iconPaths('circle-chevron-right', CircleChevronRight);
}

/** Glasses — the Master Librarian (shopkeeper) marker. */
export function shopkeeperIcon(): Path2D[] {
  return iconPaths('glasses', Glasses);
}
