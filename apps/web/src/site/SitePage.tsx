import type { Hill } from "@moneymap/client/look/contours";
import type { ReactNode } from "react";
import { APP_ROOT } from "../app/address";
import { Brand } from "../app/Brand";
import { DOWNLOADS, REPOSITORY, SERVER } from "../download/server";
import { Contours } from "../ui/Contours";
import { Icon } from "../ui/Icon";
import { useIsSignedIn } from "./useIsSignedIn";

const HILLS: Hill[] = [
  { x: 930, y: 250, rings: 13, innermost: 26, gap: 38, seed: 0.4 },
  { x: 60, y: 720, rings: 8, innermost: 30, gap: 38, seed: 2.1 },
];

interface Props {
  isDownloads?: boolean;
  /** Fills the back of the intro. Contour lines if it's left out. */
  backdrop?: ReactNode;
  intro: ReactNode;
  children: ReactNode;
}

/** A page for people who may not have MoneyMap yet, which isn't part of the app. */
export const SitePage = ({ isDownloads, backdrop, intro, children }: Props) => (
  <div className="site" ref={showLinkedPart}>
    <header className="site-top">
      <div className="site-width">
        <Brand href="/" />
        <nav aria-label="MoneyMap">
          <a href={DOWNLOADS} aria-current={isDownloads && "page"}>
            Downloads
          </a>
        </nav>
        <AccountLinks />
      </div>
    </header>
    <main>
      <div className="site-hero">
        <div className="site-hero-back">
          {backdrop ?? <Contours width={1280} height={760} hills={HILLS} />}
        </div>
        {intro}
      </div>
      {children}
    </main>
    <footer className="site-pale">
      <div className="site-width site-footer">
        <span>MoneyMap</span>
        <a href={SERVER.guide}>Setup guide</a>
        <a href={`${REPOSITORY}/releases`}>All releases</a>
        <a href={REPOSITORY}>Code on GitHub</a>
      </div>
    </footer>
  </div>
);

// The browser looks for it before the page is there.
const showLinkedPart = (page: HTMLElement | null) => {
  const id = window.location.hash.slice(1);
  if (id) page?.querySelector(`#${CSS.escape(id)}`)?.scrollIntoView();
};

const AccountLinks = () => (
  <div className="site-account">
    {useIsSignedIn() ? (
      <a className="btn btn-primary" href={APP_ROOT}>
        Dashboard <Icon name="arrowRight" />
      </a>
    ) : (
      <>
        <a className="btn btn-plain" href={APP_ROOT}>
          Log in
        </a>
        <a className="btn btn-primary" href={APP_ROOT}>
          Start free
        </a>
      </>
    )}
  </div>
);
