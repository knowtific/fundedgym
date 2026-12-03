import { useState } from 'react';
import { CELL_NAMES, Layout, LAYOUTS } from './layouts';

/** A miniature of the layout's grid, used for the button and the menu. */
function Preview({ layout, size = 22 }: { layout: Layout; size?: number }) {
  return (
    <span
      className="layout-preview"
      style={{
        width: size,
        height: size * 0.8,
        gridTemplateColumns: layout.columns,
        gridTemplateRows: layout.rows,
        gridTemplateAreas: layout.areas,
      }}
    >
      {CELL_NAMES.slice(0, layout.cells).map((n) => (
        <i key={n} style={{ gridArea: n }} />
      ))}
    </span>
  );
}

/** Top-bar "Select layout" button with TradingView's grid choices, grouped by chart count. */
export function LayoutPicker({ value, onChange }: { value: Layout; onChange: (l: Layout) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="pop-wrap">
      <button className={`tb with-icon ${open ? 'active' : ''}`} title="Select layout" onClick={() => setOpen((v) => !v)}>
        <Preview layout={value} />
      </button>
      {open && (
        <div className="popover layouts" onMouseLeave={() => setOpen(false)}>
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="layout-row">
              <span className="layout-count">{n}</span>
              {LAYOUTS.filter((l) => l.cells === n).map((l) => (
                <button
                  key={l.id}
                  className={`layout-btn ${l.id === value.id ? 'on' : ''}`}
                  title={l.label}
                  onClick={() => {
                    onChange(l);
                    setOpen(false);
                  }}
                >
                  <Preview layout={l} size={30} />
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
