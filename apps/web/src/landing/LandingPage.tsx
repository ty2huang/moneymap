import type { Hill } from "@moneymap/client/look/contours";
import type { IconName } from "@moneymap/client/look/icons";
import { APP_ROOT } from "../app/address";
import { Brand } from "../app/Brand";
import { ANDROID_APP, REPOSITORY, SERVER } from "../download/server";
import { Contours } from "../ui/Contours";
import { Icon } from "../ui/Icon";
import { PlainList } from "../ui/PlainList";
import { Downloads } from "./Downloads";
import { HomeTrails } from "./HomeTrails";
import overview from "./overview.webp";
import { PhonePreview } from "./PhonePreview";
import { useIsSignedIn } from "./useIsSignedIn";

const HILLS: Hill[] = [
  { x: 930, y: 250, rings: 13, innermost: 26, gap: 38, seed: 0.4 },
  { x: 60, y: 720, rings: 8, innermost: 30, gap: 38, seed: 2.1 },
];

export function LandingPage() {
  const isSignedIn = useIsSignedIn();
  return (
    <div className="landing" ref={showLinkedPart}>
      <div className="landing-hero">
        <Contours width={1280} height={760} hills={HILLS} />
        <header className="landing-width landing-top">
          <Brand isLight href="/" />
          <nav aria-label="On this page">
            <a href="#records">What stays home</a>
            <a href="#downloads">Downloads</a>
          </nav>
          <div className="landing-account">
            {isSignedIn ? (
              <a className="btn btn-light" href={APP_ROOT}>
                Dashboard <Icon name="arrowRight" />
              </a>
            ) : (
              <>
                <a className="btn btn-clear" href={APP_ROOT}>
                  Log in
                </a>
                <a className="btn btn-light" href={APP_ROOT}>
                  Start free
                </a>
              </>
            )}
          </div>
        </header>
        <div className="landing-width landing-intro">
          <div>
            <h1>Your household’s money, kept at home.</h1>
            <p>
              MoneyMap keeps your accounts, spending and net worth on a computer in your home.
              Everyone you share it with can open them from anywhere.
            </p>
            <div className="landing-actions">
              <a className="btn btn-gold" href={APP_ROOT}>
                {isSignedIn ? (
                  <>
                    Open your dashboard <Icon name="arrowRight" />
                  </>
                ) : (
                  "Start free"
                )}
              </a>
              <a className="btn btn-clear" href="#downloads">
                <Icon name="download" /> Downloads
              </a>
            </div>
          </div>
          <HomeTrails phoneLabel={ANDROID_APP ? "Android app" : "Your phone"} />
        </div>
      </div>
      <main>
        <section className="landing-pale">
          <div className="landing-width">
            <div className="landing-previews">
              <img
                src={overview}
                width={2560}
                height={1432}
                alt="The overview in a browser, with a made-up household’s net worth, income and spending"
              />
              <PhonePreview />
            </div>
            <div className="landing-benefits">
              <div>
                <h2>The whole picture in one place</h2>
                <p>
                  Accounts, investments, your home and what you owe add up to one net worth, for
                  every day.
                </p>
              </div>
              <div>
                <h2>Everyone on the same page</h2>
                <p>
                  Invite the people you live with. You see each other’s changes as they’re made, and
                  can look back or undo.
                </p>
              </div>
              <div>
                <h2>Typing that feels like a spreadsheet</h2>
                <p>Add transactions in rows, and paste them from Excel or Google Sheets.</p>
              </div>
            </div>
          </div>
        </section>
        <section id="records" className="landing-width landing-records">
          <h2>Your records stay on your own computer.</h2>
          <p>
            MoneyMap online signs you in and connects you to your home computer. Records are
            encrypted between your device and that computer, so it can’t read them on the way.
          </p>
          <div className="landing-split">
            <Side
              icon="server"
              title="On your home computer"
              items={[
                "Every account, transaction, asset and loan",
                "Reports, and the history of who changed what",
                "Nightly backups, in a folder you choose",
              ]}
            />
            <Side
              icon="globe"
              title="What MoneyMap online knows"
              items={[
                "Your household’s name and currency, and its members’ names, emails and roles",
                "The devices each person has approved",
                "Your home computer’s name, version and time zone, when it’s online, and when it’s backed up",
                "Internet addresses, and when and how much is sent, but not what",
              ]}
            />
          </div>
          <p>
            A new phone or browser shows a six-digit code, which you type on one you already use.
            Backups are encrypted, and only your household’s recovery key opens them.
          </p>
        </section>
        <Downloads />
      </main>
      <footer className="landing-pale">
        <div className="landing-width landing-footer">
          <span>MoneyMap</span>
          <a href={SERVER.guide}>Setup guide</a>
          <a href={`${REPOSITORY}/releases`}>All releases</a>
          <a href={REPOSITORY}>Code on GitHub</a>
        </div>
      </footer>
    </div>
  );
}

// The browser looks for it before the page is there.
const showLinkedPart = (page: HTMLElement | null) => {
  const id = window.location.hash.slice(1);
  if (id) page?.querySelector(`#${CSS.escape(id)}`)?.scrollIntoView();
};

const Side = ({ icon, title, items }: { icon: IconName; title: string; items: string[] }) => (
  <div className="landing-side">
    <h3>
      <Icon name={icon} size={26} /> {title}
    </h3>
    <PlainList>
      {items.map((item) => (
        <li key={item}>
          <Icon name="check" size={20} /> <span>{item}</span>
        </li>
      ))}
    </PlainList>
  </div>
);
