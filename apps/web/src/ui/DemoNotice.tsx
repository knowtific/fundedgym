import { useState } from 'react';
import { IS_DEMO } from '../api';
import { Icons } from './icons';

const SITE = 'https://knowtific.github.io/fundedgym/';

const KEY = 'fg.demoNotice';

/**
 * Shown above the charts while the DEMO symbol is open: its prices are made up, and why real
 * ones are not included (exchange data licences forbid sharing them). Can be hidden; the legend
 * still says "DEMO DATA".
 */
export function DemoNotice({ onGetData }: { onGetData: () => void }) {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(KEY) === 'hidden';
    } catch {
      return false;
    }
  });
  if (IS_DEMO) {
    // The online demo: always shown, it is the one thing a visitor must know.
    return (
      <div className="demo-notice" role="note">
        <span>
          <b>Online demo:</b> made-up prices, and <b>nothing is saved</b> when you close or reload this tab. FundedGym is free: install it to keep your sessions
          and practise on real prices with your own Databento key.
        </span>
        <a className="primary small" href={`${SITE}#install`}>
          Install
        </a>
      </div>
    );
  }
  if (hidden) return null;
  return (
    <div className="demo-notice" role="note">
      <span>
        <b>DEMO prices are made up</b>, for trying FundedGym. Exchange data licences do not allow sharing real prices, so to practise for real, buy bars once with your own
        Databento key: no subscription, and they stay yours.{' '}
        <a href="https://knowtific.github.io/fundedgym/docs/getting-started/market-data" target="_blank" rel="noreferrer">
          Why and how much?
        </a>
      </span>
      <button className="primary small" onClick={onGetData}>
        Get real data
      </button>
      <button
        className="icon-btn"
        title="Hide this note"
        aria-label="Hide this note"
        onClick={() => {
          setHidden(true);
          try {
            localStorage.setItem(KEY, 'hidden');
          } catch {
            /* private mode */
          }
        }}
      >
        {Icons.close}
      </button>
    </div>
  );
}
