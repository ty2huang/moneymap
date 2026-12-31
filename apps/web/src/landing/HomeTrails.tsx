import { House } from "../site/House";

export const HomeTrails = () => (
  <div className="trails">
    <svg viewBox="0 0 600 500" fill="none" aria-hidden="true">
      <g stroke="var(--gold)" strokeWidth="5" strokeLinecap="round" strokeDasharray=".1 13">
        <path d="M112 372C130 300 180 318 216 282S258 246 300 236" />
        <path d="M500 396C520 330 452 330 428 296S392 246 350 238" />
      </g>
      <House />
      <rect x="46" y="378" width="132" height="84" rx="9" fill="#fff" />
      <rect x="54" y="386" width="116" height="68" rx="4" fill="#dcefe9" />
      <path
        d="M64 440c18-4 22-18 40-18s26-18 56-22"
        stroke="#0f6b62"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path d="M28 466h168l-9 12H37z" fill="#d5e8e3" />
      <rect x="468" y="398" width="62" height="104" rx="13" fill="#fff" />
      <rect x="475" y="406" width="48" height="88" rx="7" fill="#dcefe9" />
      <path d="M475 413a7 7 0 0 1 7-7h34a7 7 0 0 1 7 7v24h-48z" fill="#0f6b62" />
      <path
        d="M482 450h34M482 462h24M482 474h29"
        stroke="#0f6b62"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </svg>
    <span className="trails-home">Your home computer</span>
    <span className="trails-laptop">Any browser</span>
    <span className="trails-phone">Android app</span>
  </div>
);
