import type { Hill } from "@moneymap/client/look/contours";
import { useMutation } from "@tanstack/react-query";
import { Avatar } from "../app/Avatar";
import { Brand } from "../app/Brand";
import { Contours } from "../ui/Contours";
import { Icon } from "../ui/Icon";
import { signInWithGoogle } from "./api";

const HILLS: Hill[] = [
  { x: 560, y: 120, rings: 10, innermost: 26, gap: 34, seed: 0.4 },
  { x: 40, y: 860, rings: 9, innermost: 36, gap: 36, seed: 2.1 },
];

export function SignIn({ isInvited }: { isInvited: boolean }) {
  const signIn = useMutation({ mutationFn: signInWithGoogle });
  // Google's side adds it when it sends someone back without signing them in.
  const wasRefused = new URLSearchParams(window.location.search).has("error");
  const isLeaving = signIn.isPending || signIn.isSuccess;
  return (
    <div className="auth">
      <aside className="auth-brand brand-panel">
        <Contours width={600} height={900} hills={HILLS} />
        <Brand isLight />
        <Preview />
        <div className="auth-copy">
          <h1 className="auth-headline">Your household’s money, mapped out together.</h1>
          <p>Accounts, assets and spending for everyone you share a home with.</p>
        </div>
      </aside>
      <main className="auth-main">
        <div className="auth-card">
          <div className="auth-mobile-brand">
            <Brand />
          </div>
          <h2 className="auth-title">
            {isInvited ? "Sign in to join the household" : "Sign in to MoneyMap"}
          </h2>
          <button
            type="button"
            className="btn btn-secondary btn-lg btn-block"
            disabled={isLeaving}
            onClick={() => signIn.mutate()}
          >
            <GoogleLogo /> {isLeaving ? "Opening Google…" : "Continue with Google"}
          </button>
          {(signIn.isError || (wasRefused && signIn.isIdle)) && (
            <p className="auth-error" role="alert">
              {signIn.isError
                ? "MoneyMap couldn’t be reached. Check your connection and try again."
                : "You weren’t signed in. Try again, and choose an account that’s allowed to use MoneyMap."}
            </p>
          )}
          <p className="auth-note">
            Your records are kept on your household’s own computer. MoneyMap doesn’t store them.
          </p>
        </div>
      </main>
    </div>
  );
}

const SPARK = [0.3, 0.34, 0.31, 0.4, 0.43, 0.41, 0.5, 0.55, 0.53, 0.62, 0.68, 0.74]
  .map((y, i) => `${((i * 280) / 11).toFixed(1)} ${(52 - ((y - 0.26) / 0.5) * 44).toFixed(1)}`)
  .join(" L");

const Preview = () => (
  <div className="auth-preview" aria-hidden="true">
    <div className="preview-wrap">
      <div className="preview-card">
        <div className="preview-top">
          <div>
            <div className="preview-label">Net worth</div>
            <div className="preview-value">$604,974</div>
          </div>
          <span className="preview-delta">
            <Icon name="arrowUp" size={12} /> 2.1% this month
          </span>
        </div>
        <svg
          className="preview-spark"
          viewBox="0 0 280 56"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path d={`M${SPARK} L280 56 L0 56 Z`} fill="#fff" fillOpacity="0.1" />
          <path
            d={`M${SPARK}`}
            fill="none"
            stroke="#fff"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <ul className="preview-rows">
          <li>
            <span className="preview-ico">
              <Icon name="landmark" size={15} />
            </span>
            <span>Everyday Chequing</span>
            <strong>$4,812</strong>
          </li>
          <li>
            <span className="preview-ico">
              <Icon name="home" size={15} />
            </span>
            <span>42 Maple Ave</span>
            <strong>$865,000</strong>
          </li>
          <li>
            <span className="preview-ico">
              <Icon name="card" size={15} />
            </span>
            <span>Cash Back Visa</span>
            <strong>−$1,284</strong>
          </li>
        </ul>
      </div>
      <div className="preview-pill">
        <Avatar person={{ userId: "u_sam", name: "Sam Lee", role: "editor" }} size={24} />
        <span>
          <strong>Sam</strong> added 3 transactions
        </span>
      </div>
    </div>
  </div>
);

const GoogleLogo = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path
      fill="#FFC107"
      d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
    />
    <path
      fill="#FF3D00"
      d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
    />
    <path
      fill="#4CAF50"
      d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
    />
    <path
      fill="#1976D2"
      d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
    />
  </svg>
);
