import { ReactNode, useEffect, useRef, useState } from 'react';
import { DrawingType, ToolGroup, TOOLS, TOOL_BY_TYPE } from '../chart/drawings';
import { Icons } from './icons';

const SHORTCUTS: Partial<Record<DrawingType, string>> = { trendline: 'Alt+T', hline: 'Alt+H', vline: 'Alt+V', fib: 'Alt+F', rect: 'Alt+R' };

/** Tools pinned to the bar by default (the star in a group's menu adds or removes one). */
const DEFAULT_FAVORITES: DrawingType[] = ['hline', 'rect'];

/** Holding a group button this long opens its menu (TradingView behaviour). */
const HOLD_MS = 350;

function loadFavorites(): DrawingType[] {
  try {
    const saved = JSON.parse(localStorage.getItem('fg.toolfavs') ?? 'null') as DrawingType[] | null;
    if (Array.isArray(saved)) return saved.filter((t) => TOOL_BY_TYPE.has(t));
  } catch {
    /* ignore */
  }
  return DEFAULT_FAVORITES;
}

const GROUPS: Array<{ id: ToolGroup; label: string; icon: ReactNode; first: DrawingType }> = [
  { id: 'lines', label: 'Trend line tools', icon: Icons.trendline, first: 'trendline' },
  { id: 'fib', label: 'Gann and Fibonacci tools', icon: Icons.fib, first: 'fib' },
  { id: 'patterns', label: 'Patterns', icon: Icons.patterns, first: 'xabcd' },
  { id: 'forecast', label: 'Forecasting and measurement tools', icon: Icons.long, first: 'long' },
  { id: 'shapes', label: 'Geometric shapes', icon: Icons.brush, first: 'brush' },
  { id: 'annotations', label: 'Annotation tools', icon: Icons.text, first: 'text' },
];

/** Icon for a specific tool if we have one, else its group's icon. */
function toolIcon(type: DrawingType): ReactNode {
  const own = (Icons as Record<string, ReactNode>)[type];
  if (own) return own;
  return GROUPS.find((g) => g.id === TOOL_BY_TYPE.get(type)?.group)?.icon ?? Icons.trendline;
}

export interface DrawFlags {
  magnet: boolean;
  stay: boolean;
  locked: boolean;
  hidden: boolean;
}

interface Props {
  tool: DrawingType | null;
  onTool: (t: DrawingType | null) => void;
  onRemoveAll: () => void;
  hasDrawings: boolean;
  flags: DrawFlags;
  onFlags: (f: Partial<DrawFlags>) => void;
}

function loadCurrent(): Record<ToolGroup, DrawingType> {
  const base = Object.fromEntries(GROUPS.map((g) => [g.id, g.first])) as Record<ToolGroup, DrawingType>;
  try {
    const saved = JSON.parse(localStorage.getItem('fg.toolgroups') ?? '{}') as Record<string, DrawingType>;
    for (const [k, v] of Object.entries(saved)) if (TOOL_BY_TYPE.get(v)?.group === k) base[k as ToolGroup] = v;
  } catch {
    /* ignore */
  }
  return base;
}

/**
 * TradingView-style left toolbar. Each group button shows the group's last-used tool: click it to
 * draw with that tool; press and hold it, right-click it, or click its corner arrow to open the
 * group's menu. Starred tools get their own button below the groups. The active tool stays
 * highlighted until it is used or Esc.
 */
export function DrawBar({ tool, onTool, onRemoveAll, hasDrawings, flags, onFlags }: Props) {
  const [current, setCurrent] = useState(loadCurrent);
  const [open, setOpen] = useState<ToolGroup | null>(null);
  const [favorites, setFavorites] = useState<DrawingType[]>(loadFavorites);
  const hold = useRef<{ timer: number; opened: boolean } | null>(null);

  const toggleFavorite = (t: DrawingType) => {
    const next = favorites.includes(t) ? favorites.filter((x) => x !== t) : [...favorites, t];
    setFavorites(next);
    try {
      localStorage.setItem('fg.toolfavs', JSON.stringify(next));
    } catch {
      /* private mode */
    }
  };

  const startHold = (g: ToolGroup) => {
    if (hold.current) window.clearTimeout(hold.current.timer);
    const h = { timer: 0, opened: false };
    h.timer = window.setTimeout(() => {
      h.opened = true;
      setOpen(g);
    }, HOLD_MS);
    hold.current = h;
  };
  const endHold = () => {
    if (hold.current) window.clearTimeout(hold.current.timer);
  };

  // Selecting a tool by shortcut or menu makes it the group's current tool.
  useEffect(() => {
    if (!tool) return;
    const g = TOOL_BY_TYPE.get(tool)?.group;
    if (g && current[g] !== tool) {
      const next = { ...current, [g]: tool };
      setCurrent(next);
      try {
        localStorage.setItem('fg.toolgroups', JSON.stringify(next));
      } catch {
        /* private mode */
      }
    }
  }, [tool, current]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.flyout, .group-arrow, .tool-wrap')) setOpen(null);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);

  const titleOf = (t: DrawingType) => {
    const label = TOOL_BY_TYPE.get(t)?.label ?? t;
    return SHORTCUTS[t] ? `${label} (${SHORTCUTS[t]})` : label;
  };

  return (
    <aside className="drawbar">
      <button className={`tool ${tool === null ? 'active' : ''}`} title="Cross (Esc)" onClick={() => onTool(null)}>
        {Icons.cursor}
      </button>
      <div className="tool-group">
        {GROUPS.map((g) => {
          const cur = current[g.id];
          const groupActive = tool !== null && TOOL_BY_TYPE.get(tool)?.group === g.id;
          const shown = groupActive ? tool! : cur;
          return (
            <div key={g.id} className="tool-wrap">
              <button
                className={`tool ${groupActive ? 'active' : ''}`}
                title={`${titleOf(shown)}. Hold or right-click for all ${g.label.toLowerCase()}`}
                aria-pressed={groupActive}
                aria-haspopup="menu"
                onPointerDown={(e) => e.button === 0 && startHold(g.id)}
                onPointerUp={endHold}
                onPointerLeave={endHold}
                onContextMenu={(e) => {
                  e.preventDefault();
                  endHold();
                  setOpen(open === g.id ? null : g.id);
                }}
                onClick={() => {
                  // A long press opened the menu: that press does not also pick the tool.
                  if (hold.current?.opened) {
                    hold.current = null;
                    return;
                  }
                  setOpen(null);
                  onTool(groupActive ? null : shown);
                }}
              >
                {toolIcon(shown)}
              </button>
              <button className={`group-arrow ${open === g.id ? 'open' : ''}`} title={`${g.label}: all tools`} aria-label={`${g.label}: all tools`} onClick={() => setOpen(open === g.id ? null : g.id)}>
                <svg width="6" height="6" viewBox="0 0 6 6" aria-hidden="true">
                  <path d="M6 0V6H0Z" fill="currentColor" />
                </svg>
              </button>
              {open === g.id && (
                <div className="flyout" role="menu">
                  <div className="flyout-title">{g.label}</div>
                  {[...new Set(TOOLS.filter((t) => t.group === g.id).map((t) => t.section))].map((section) => (
                    <div key={section}>
                      <div className="flyout-section">{section}</div>
                      {TOOLS.filter((t) => t.group === g.id && t.section === section).map((t) => (
                        <div key={t.type} className={`flyout-item ${tool === t.type ? 'on' : ''}`}>
                          <button
                            role="menuitem"
                            className="fi-pick"
                            onClick={() => {
                              onTool(t.type);
                              setOpen(null);
                            }}
                          >
                            <span className="fi-icon">{toolIcon(t.type)}</span>
                            <span>{t.label}</span>
                            {SHORTCUTS[t.type] && <span className="fi-key">{SHORTCUTS[t.type]}</span>}
                          </button>
                          <button
                            className={`fi-star ${favorites.includes(t.type) ? 'on' : ''}`}
                            title={favorites.includes(t.type) ? 'Remove from the toolbar' : 'Add to the toolbar'}
                            aria-label={`${favorites.includes(t.type) ? 'Unpin' : 'Pin'} ${t.label}`}
                            onClick={() => toggleFavorite(t.type)}
                          >
                            ★
                          </button>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {favorites.length > 0 && (
        <div className="tool-group favorites" aria-label="Pinned tools">
          {favorites.map((t) => (
            <button key={t} className={`tool ${tool === t ? 'active' : ''}`} title={`${titleOf(t)} (pinned: unpin with the star in its group's menu)`} aria-pressed={tool === t} onClick={() => onTool(tool === t ? null : t)}>
              {toolIcon(t)}
            </button>
          ))}
        </div>
      )}
      <div className="tool-group">
        <button className={`tool ${flags.magnet ? 'active' : ''}`} title="Magnet mode: snap to open/high/low/close" onClick={() => onFlags({ magnet: !flags.magnet })}>
          {Icons.magnet}
        </button>
        <button className={`tool ${flags.stay ? 'active' : ''}`} title="Stay in drawing mode" onClick={() => onFlags({ stay: !flags.stay })}>
          {Icons.stay}
        </button>
        <button className={`tool ${flags.locked ? 'active' : ''}`} title="Lock all drawings" onClick={() => onFlags({ locked: !flags.locked })}>
          {Icons.lock}
        </button>
        <button className={`tool ${flags.hidden ? 'active' : ''}`} title="Hide all drawings" onClick={() => onFlags({ hidden: !flags.hidden })}>
          {Icons.eye}
        </button>
      </div>
      <div className="spacer" />
      <button
        className="tool danger"
        title="Remove all drawings"
        disabled={!hasDrawings}
        onClick={() => {
          if (window.confirm('Remove all drawings on this session?')) onRemoveAll();
        }}
      >
        {Icons.trash}
      </button>
    </aside>
  );
}
