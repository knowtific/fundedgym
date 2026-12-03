import { Icons } from './icons';

const GROUPS: Array<{ title: string; note?: string; keys: Array<[string, string]> }> = [
  {
    title: 'Trading',
    note: 'Uses the order panel: its size (contracts or risk), bracket, break-even and trailing settings.',
    keys: [
      ['Shift + B', 'Buy at market'],
      ['Shift + S', 'Sell at market'],
      ['Shift + C', 'Close the position'],
      ['Shift + F', 'Flatten: close the position and cancel every order'],
      ['Shift + E', 'Move the stop to break-even (entry + the panel’s offset)'],
      ['Shift + T', 'Start / stop trailing the stop'],
    ],
  },
  {
    title: 'Replay',
    keys: [
      ['Space', 'Play / pause'],
      ['→', 'Forward one step'],
      ['←', 'Back one step'],
      ['Shift + →', 'Next session open'],
    ],
  },
  {
    title: 'Chart',
    keys: [
      ['/', 'Indicators'],
      ['Alt + T', 'Trend line'],
      ['Alt + H', 'Horizontal line'],
      ['Alt + V', 'Vertical line'],
      ['Alt + F', 'Fib retracement'],
      ['Alt + R', 'Rectangle'],
      ['Hold a tool button', 'All tools of that group (or right-click it, or its corner arrow); the star pins a tool to the bar'],
      ['Esc', 'Cancel the drawing / tool, or deselect'],
      ['Delete', 'Delete the selected drawing'],
      ['?', 'This list'],
    ],
  },
];

/** Every keyboard shortcut, opened with "?". */
export function ShortcutsDialog({ hotkeys, onClose }: { hotkeys: boolean; onClose: () => void }) {
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal shortcuts-modal" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" tabIndex={-1} ref={(el) => el?.focus()} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <header className="modal-head plain">
          <h2>Keyboard shortcuts</h2>
          <button className="icon-btn" title="Close" onClick={onClose}>
            {Icons.close}
          </button>
        </header>
        <div className="modal-body">
          {GROUPS.map((g) => (
            <section key={g.title} className="kgroup">
              <h3>
                {g.title}
                {g.title === 'Trading' && !hotkeys && <span className="kwarn"> · off (turn on “Keyboard trading” in the order panel)</span>}
              </h3>
              {g.note && <p className="muted">{g.note}</p>}
              <table>
                <tbody>
                  {g.keys.map(([k, what]) => (
                    <tr key={k}>
                      <td>
                        <kbd>{k}</kbd>
                      </td>
                      <td>{what}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
