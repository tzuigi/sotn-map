import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { X } from 'lucide-react';

interface InspectorSheetProps {
  open: boolean;
  title: string;
  isMobile: boolean;
  side?: 'left' | 'right';
  onClose: () => void;
  children: ReactNode;
}

/**
 * Mobile: draggable bottom sheet (40dvh peek → 85dvh expanded).
 * Desktop: floating right-hand card, max 360px wide.
 */
export function InspectorSheet({
  open,
  title,
  isMobile,
  side = 'right',
  onClose,
  children,
}: InspectorSheetProps) {
  const [expanded, setExpanded] = useState(false);
  const [dragY, setDragY] = useState(0);
  const dragRef = useRef({ active: false, startY: 0 });
  const sectionRef = useRef<HTMLElement | null>(null);
  const [closePos, setClosePos] = useState<{ x: number; y: number } | null>(null);
  const [closeArmed, setCloseArmed] = useState(false);
  const suppressCloseUntilRef = useRef(0);
  const closeDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    timer: number | null;
    dragging: boolean;
  } | null>(null);

  useEffect(() => {
    if (!open) {
      setExpanded(false);
      setDragY(0);
      setClosePos(null);
      setCloseArmed(false);
    }
  }, [open]);

  useEffect(() => {
    if (!isMobile) setExpanded(false);
  }, [isMobile]);

  if (!open) return null;

  if (!isMobile) {
    return (
      <aside className={`inspector-card inspector-card-${side}`} aria-label={title}>
        <div className="inspector-card-head">
          <button
            type="button"
            className="sheet-close"
            aria-label="Close inspector"
            onClick={onClose}
          >
            <X size={22} />
          </button>
        </div>
        <div className="inspector-card-body">{children}</div>
      </aside>
    );
  }

  const onHandleDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragRef.current = { active: true, startY: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragY(0);
  };

  const onHandleMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    setDragY(event.clientY - dragRef.current.startY);
  };

  const onHandleUp = () => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    if (dragY > 70) {
      if (expanded) setExpanded(false);
      else onClose();
    } else if (dragY < -50) {
      setExpanded(true);
    }
    setDragY(0);
  };

  // Bottom-centre close button: a tap closes the sheet, but holding it for a
  // beat (emulator-button style) lets you drag it anywhere on the pane.
  const onCloseDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const section = sectionRef.current;
    if (!section) return;
    const sr = section.getBoundingClientRect();
    const br = event.currentTarget.getBoundingClientRect();
    event.currentTarget.setPointerCapture(event.pointerId);
    const drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origX: closePos ? closePos.x : br.left - sr.left,
      origY: closePos ? closePos.y : br.top - sr.top,
      timer: null as number | null,
      dragging: false,
    };
    drag.timer = window.setTimeout(() => {
      drag.dragging = true;
      setCloseArmed(true);
    }, 380);
    closeDragRef.current = drag;
  };

  const onCloseMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = closeDragRef.current;
    const section = sectionRef.current;
    if (!drag || !section || drag.pointerId !== event.pointerId) return;
    const moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    if (!drag.dragging && moved > 10) {
      drag.dragging = true;
      if (drag.timer !== null) window.clearTimeout(drag.timer);
      drag.timer = null;
      setCloseArmed(true);
    }
    if (!drag.dragging) return;
    const sr = section.getBoundingClientRect();
    const size = event.currentTarget.offsetWidth || 44;
    const x = Math.min(
      sr.width - size - 4,
      Math.max(4, drag.origX + (event.clientX - drag.startX))
    );
    const y = Math.min(
      sr.height - size - 4,
      Math.max(4, drag.origY + (event.clientY - drag.startY))
    );
    setClosePos({ x, y });
  };

  const onCloseEnd = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = closeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.timer !== null) window.clearTimeout(drag.timer);
    closeDragRef.current = null;
    setCloseArmed(false);
    // Swallow the click that follows this pointer-up either way; a plain tap
    // closes right here instead of waiting for that click.
    suppressCloseUntilRef.current = Date.now() + 600;
    if (!drag.dragging) onClose();
  };

  const onCloseCancel = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = closeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.timer !== null) window.clearTimeout(drag.timer);
    closeDragRef.current = null;
    setCloseArmed(false);
  };

  const onCloseClick = () => {
    if (Date.now() < suppressCloseUntilRef.current) return;
    onClose();
  };

  return (
    <section
      ref={sectionRef}
      className={`inspector-sheet${expanded ? ' is-expanded' : ''}`}
      style={dragY !== 0 ? { transform: `translateY(${dragY}px)` } : undefined}
      aria-label={title}
    >
      <div
        className="sheet-handle"
        onPointerDown={onHandleDown}
        onPointerMove={onHandleMove}
        onPointerUp={onHandleUp}
        onPointerCancel={onHandleUp}
      >
        <span />
      </div>
      <button
        type="button"
        className="sheet-close sheet-close-floating"
        aria-label="Close inspector"
        title="Tap to close — hold and drag to move"
        style={
          closePos
            ? {
                left: closePos.x,
                top: closePos.y,
                bottom: 'auto',
                transform: closeArmed ? 'scale(1.12)' : 'none',
              }
            : undefined
        }
        onPointerDown={onCloseDown}
        onPointerMove={onCloseMove}
        onPointerUp={onCloseEnd}
        onPointerCancel={onCloseCancel}
        onClick={onCloseClick}
      >
        <X size={22} />
      </button>
      <div className="inspector-sheet-body">{children}</div>
    </section>
  );
}
