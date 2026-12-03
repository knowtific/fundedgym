/**
 * Toolbar icons, drawn in the style of TradingView's 28×28 line icons (our own artwork).
 */
import type { ReactNode } from 'react';

const Svg = ({ children, size = 28 }: { children: ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

const Dot = ({ x, y }: { x: number; y: number }) => <circle cx={x} cy={y} r="2" fill="#131722" />;

export const Icons = {
  cursor: (
    <Svg>
      <path d="M14 5v18M5 14h18" />
    </Svg>
  ),
  trendline: (
    <Svg>
      <path d="M7.5 20.5l13-13" />
      <Dot x={7} y={21} />
      <Dot x={21} y={7} />
    </Svg>
  ),
  ray: (
    <Svg>
      <path d="M8.5 19.5L24 4" />
      <Dot x={8} y={20} />
      <Dot x={14} y={14} />
    </Svg>
  ),
  extended: (
    <Svg>
      <path d="M3 25L25 3" />
      <Dot x={10} y={18} />
      <Dot x={18} y={10} />
    </Svg>
  ),
  hline: (
    <Svg>
      <path d="M3 14h22" />
      <Dot x={14} y={14} />
    </Svg>
  ),
  hray: (
    <Svg>
      <path d="M9 14h16" />
      <Dot x={8} y={14} />
    </Svg>
  ),
  vline: (
    <Svg>
      <path d="M14 3v22" />
      <Dot x={14} y={14} />
    </Svg>
  ),
  rect: (
    <Svg>
      <rect x="6.5" y="8.5" width="15" height="11" />
      <Dot x={6.5} y={8.5} />
      <Dot x={21.5} y={19.5} />
    </Svg>
  ),
  fib: (
    <Svg>
      <path d="M4 6h20M4 11h20M4 16h20M4 22h20" />
      <path d="M6 22L22 6" strokeDasharray="2 2" />
    </Svg>
  ),
  channel: (
    <Svg>
      <path d="M4 17L17 4M11 24L24 11" />
      <Dot x={7} y={14} />
      <Dot x={21} y={14} />
    </Svg>
  ),
  text: (
    <Svg>
      <path d="M8 7h12M14 7v15M11.5 22h5" />
    </Svg>
  ),
  long: (
    <Svg>
      <rect x="6.5" y="5.5" width="15" height="8" fill="rgba(8,153,129,0.35)" stroke="#089981" />
      <rect x="6.5" y="13.5" width="15" height="7" fill="rgba(242,54,69,0.35)" stroke="#f23645" />
      <Dot x={6.5} y={13.5} />
    </Svg>
  ),
  short: (
    <Svg>
      <rect x="6.5" y="5.5" width="15" height="7" fill="rgba(242,54,69,0.35)" stroke="#f23645" />
      <rect x="6.5" y="12.5" width="15" height="8" fill="rgba(8,153,129,0.35)" stroke="#089981" />
      <Dot x={6.5} y={12.5} />
    </Svg>
  ),
  patterns: (
    <Svg>
      <path d="M4 20l5-11 5 8 4-9 6 12" />
      <Dot x={9} y={9} />
      <Dot x={18} y={8} />
    </Svg>
  ),
  brush: (
    <Svg>
      <path d="M5 21c3 0 4-2 4-4 0-1.5 1-2.5 2.5-2.5S14 16 14 17.5C14 20 10 21 5 21z" />
      <path d="M12.5 14.5L22 5l1 1-9.5 9.5" />
    </Svg>
  ),
  arrow: (
    <Svg>
      <path d="M6 22L21 7M14 7h7v7" />
    </Svg>
  ),
  circle: (
    <Svg>
      <circle cx="14" cy="14" r="8" />
    </Svg>
  ),
  ellipse: (
    <Svg>
      <ellipse cx="14" cy="14" rx="10" ry="6" />
    </Svg>
  ),
  triangle: (
    <Svg>
      <path d="M14 6l9 15H5z" />
    </Svg>
  ),
  crossline: (
    <Svg>
      <path d="M3 14h22M14 3v22" />
      <Dot x={14} y={14} />
    </Svg>
  ),
  pricerange: (
    <Svg>
      <path d="M14 5v18M10 9l4-4 4 4M10 19l4 4 4-4" />
    </Svg>
  ),
  daterange: (
    <Svg>
      <path d="M5 14h18M9 10l-4 4 4 4M19 10l4 4-4 4" />
    </Svg>
  ),
  // Both at once: a measuring corner (price up, time right) and the box it spans.
  datepricerange: (
    <Svg>
      <path d="M7 6v15h15M4.5 8.5L7 6l2.5 2.5M19.5 18.5L22 21l-2.5 2.5" />
      <path d="M7 9h12v12" strokeDasharray="2 2" />
    </Svg>
  ),
  // A VWAP curve that starts at the bar you anchor it to.
  avwap: (
    <Svg>
      <path d="M6 21c3-1 5-9 9-10s6 2 8 1" />
      <path d="M6 21v3" />
      <Dot x={6} y={21} />
    </Svg>
  ),
  // Volume at each price: horizontal bars from a baseline, the longest is the point of control.
  volprofile: (
    <Svg>
      <path d="M6 5v18" />
      <path d="M6 8h6M6 11h10M6 14h15M6 17h8M6 20h4" strokeWidth="2.2" strokeLinecap="butt" />
    </Svg>
  ),
  note: (
    <Svg>
      <path d="M6 7h16v11h-9l-4 4v-4H6z" />
    </Svg>
  ),
  flag: (
    <Svg>
      <path d="M8 23V5M8 6l12 4-12 4" />
    </Svg>
  ),
  magnet: (
    <Svg>
      <path d="M7 6v8a7 7 0 0014 0V6h-4v8a3 3 0 01-6 0V6z" />
      <path d="M7 10h4M17 10h4" />
    </Svg>
  ),
  stay: (
    <Svg>
      <path d="M8 20l11-11 3 3-11 11H8z" />
      <path d="M5 8h6M8 5v6" />
    </Svg>
  ),
  lock: (
    <Svg>
      <rect x="7" y="12.5" width="14" height="10" rx="1.5" />
      <path d="M10 12.5V9a4 4 0 018 0v3.5" />
    </Svg>
  ),
  eye: (
    <Svg>
      <path d="M3 14s4-7 11-7 11 7 11 7-4 7-11 7S3 14 3 14z" />
      <circle cx="14" cy="14" r="3" />
    </Svg>
  ),
  trash: (
    <Svg>
      <path d="M7 9h14M11 9V6.5h6V9M9 9l1 13h8l1-13M12.5 12.5v6M15.5 12.5v6" />
    </Svg>
  ),
  play: (
    <Svg size={22}>
      <path d="M9 7l11 7-11 7z" fill="currentColor" stroke="none" />
    </Svg>
  ),
  pause: (
    <Svg size={22}>
      <path d="M9 7v14M19 7v14" strokeWidth="2.5" />
    </Svg>
  ),
  stepForward: (
    <Svg size={22}>
      <path d="M7 7l10 7-10 7z" fill="currentColor" stroke="none" />
      <path d="M21 7v14" strokeWidth="2" />
    </Svg>
  ),
  stepBack: (
    <Svg size={22}>
      <path d="M21 7L11 14l10 7z" fill="currentColor" stroke="none" />
      <path d="M7 7v14" strokeWidth="2" />
    </Svg>
  ),
  nextSession: (
    <Svg size={22}>
      <path d="M5 7l8 7-8 7zM13 7l8 7-8 7z" fill="currentColor" stroke="none" />
      <path d="M23.5 7v14" strokeWidth="2" />
    </Svg>
  ),
  latest: (
    <Svg size={22}>
      <path d="M6 14h13M14 9l5 5-5 5M22 7v14" />
    </Svg>
  ),
  indicators: (
    <Svg size={22}>
      <path d="M4 21c3-9 5-12 7-12s3 6 5 6 4-6 8-10" />
    </Svg>
  ),
  sessions: (
    <Svg size={22}>
      <rect x="5" y="6" width="18" height="16" rx="2" />
      <path d="M5 11h18M10 4v4M18 4v4" />
    </Svg>
  ),
  close: (
    <Svg size={20}>
      <path d="M7 7l14 14M21 7L7 21" strokeWidth="1.5" />
    </Svg>
  ),
};
