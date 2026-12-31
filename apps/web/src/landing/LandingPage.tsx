import type { IconName } from "@moneymap/client/look/icons";
import { APP_ROOT } from "../app/address";
import { DOWNLOADS, SERVER } from "../download/server";
import { PhonePreview } from "../site/PhonePreview";
import { SitePage } from "../site/SitePage";
import { useIsSignedIn } from "../site/useIsSignedIn";
import { Icon } from "../ui/Icon";
import { PlainList } from "../ui/PlainList";
import { Landscape } from "./Landscape";
import overview from "./overview.webp";

export const LandingPage = () => (
  <SitePage backdrop={<Landscape />} intro={<Intro />}>
    <section className="site-pale">
      <div className="site-width">
        <div className="landing-previews">
          <div className="browser">
            <div className="browser-bar" aria-hidden="true">
              <i />
              <i />
              <i />
              <span>usemoneymap.ca</span>
            </div>
            <img
              src={overview}
              width={2054}
              height={1392}
              alt="The overview in a browser, with a made-up household’s net worth, income and spending"
            />
          </div>
          <PhonePreview />
        </div>
        <div className="landing-benefits">
          <div>
            <h2>The whole picture in one place</h2>
            <p>
              Accounts, investments, your home and what you owe add up to one net worth, for every
              day.
            </p>
          </div>
          <div>
            <h2>Everyone on the same page</h2>
            <p>
              Invite the people you live with. You see each other’s changes as they’re made, and can
              look back or undo.
            </p>
          </div>
          <div>
            <h2>Entries added in a spreadsheet</h2>
            <p>Add transactions in rows, and paste them to Excel or Google Sheets.</p>
          </div>
        </div>
      </div>
    </section>
    <section id="records" className="site-width landing-records">
      <h2>Your records stay on your own computer.</h2>
      <p>
        The MoneyMap cloud servers sign you in and connect you to your home computer. Records are
        encrypted between your device and that computer, so our cloud servers can’t read them on the
        way.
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
          title="What the MoneyMap cloud servers know"
          items={[
            "Your household’s name and currency, and the time zone you set it up in",
            "Its members’ names, emails, household roles, and approved devices",
            "Your home computer’s name, its version of MoneyMap Server, and when it’s online",
            "Internet addresses, browser versions, and when your financial data is sent and its size, but never what data is sent",
          ]}
        />
      </div>
      <p>
        A new phone or browser shows a six-digit code, which you type on one you already use.
        Backups are encrypted, and only your household’s recovery key opens them.
      </p>
    </section>
    <section className="site-pale">
      <div className="site-width landing-start">
        <div>
          <h2>Start with a computer at home.</h2>
          <p>
            Install {SERVER.name} on one that’s always on and online, and never leaves your home{" "}
            <span className="nowrap">Wi-Fi</span>. Then open MoneyMap in any browser, or in the
            Android app.
          </p>
        </div>
        <a className="btn btn-primary btn-big" href={DOWNLOADS}>
          <Icon name="download" /> Downloads
        </a>
      </div>
    </section>
  </SitePage>
);

function Intro() {
  const isSignedIn = useIsSignedIn();
  return (
    <div className="site-width landing-intro">
      <h1>Your household’s money, kept at home.</h1>
      <p>
        MoneyMap keeps your accounts, spending and net worth on a computer in your home. Everyone
        you share it with can open them from anywhere.
      </p>
      <div className="landing-actions">
        <a className="btn btn-gold btn-big" href={APP_ROOT}>
          {isSignedIn ? (
            <>
              Open your dashboard <Icon name="arrowRight" />
            </>
          ) : (
            "Start free"
          )}
        </a>
        <a className="btn btn-clear btn-big" href={DOWNLOADS}>
          <Icon name="download" /> Downloads
        </a>
      </div>
    </div>
  );
}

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
