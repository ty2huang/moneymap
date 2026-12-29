import { APP_ROOT } from "./address";

export const Brand = ({ isLight = false, href = APP_ROOT }) => (
  <a className={`brand ${isLight ? "light" : ""}`} href={href} aria-label="MoneyMap home">
    <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="currentColor" className="brand-bg" />
      <g fill="none" stroke="#fff" strokeWidth="2">
        <path d="M7.5 10.5 13 8.5l6 2 5.5-2v13l-5.5 2-6-2-5.5 2z" strokeLinejoin="round" />
        <path d="M13 8.5v13M19 10.5v13" strokeLinecap="round" />
      </g>
    </svg>
    <span>MoneyMap</span>
  </a>
);
