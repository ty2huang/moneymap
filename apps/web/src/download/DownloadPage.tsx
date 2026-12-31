import type { ReactNode } from "react";
import { APP_ROOT } from "../app/address";
import { House } from "../site/House";
import { PhonePreview } from "../site/PhonePreview";
import { SitePage } from "../site/SitePage";
import { Icon } from "../ui/Icon";
import { PlainList } from "../ui/PlainList";
import { AllDownloads } from "./AllDownloads";
import { Terminal } from "./Command";
import { ServerWindow } from "./ServerWindow";
import type { System } from "./SystemLogo";
import { ANDROID_APP, INSTALL_GUIDE, SERVER } from "./server";

/** `system` is what the visitor has, and undefined if it isn't one of these. */
export const DownloadPage = ({ system }: { system: System | undefined }) => (
  <SitePage isDownloads intro={system ? INTROS[system] : <AnySystem />}>
    <AllDownloads system={system} />
  </SitePage>
);

const Intro = ({ picture, children }: { picture: ReactNode; children: ReactNode }) => (
  <div className="site-width download-intro">
    <div className="download-focus">{children}</div>
    <div className="download-picture">{picture}</div>
  </div>
);

const AboutServer = () => (
  <>
    <p className="download-lead">
      Keeps your household’s records on a computer at home.{" "}
      <span className="nowrap">Pick one that’s:</span>
    </p>
    <PlainList>
      <li>
        <Icon name="power" /> Always on and online
      </li>
      <li>
        <Icon name="wifi" />
        <span>
          Never leaves your home <span className="nowrap">Wi-Fi</span>
        </span>
      </li>
    </PlainList>
  </>
);

const HousePicture = () => (
  <svg className="download-house" viewBox="202 27 246 246" fill="none" aria-hidden="true">
    <House />
  </svg>
);

const OpenMoneyMap = () => (
  <a className="btn btn-gold btn-big" href={APP_ROOT}>
    <Icon name="globe" /> Open MoneyMap
  </a>
);

const AnySystem = () => (
  <Intro picture={<HousePicture />}>
    <h1>Download {SERVER.name}</h1>
    <AboutServer />
  </Intro>
);

const INTROS: Record<System, ReactNode> = {
  windows: (
    <Intro picture={<ServerWindow />}>
      <h1>{SERVER.name} for Windows</h1>
      <AboutServer />
      <a className="btn btn-gold btn-big" href={SERVER.windowsApp}>
        <Icon name="download" /> Download for Windows
      </a>
      <p>
        Windows 10 or 11. If Windows warns you, choose More info, then Run anyway.{" "}
        <a href={`${INSTALL_GUIDE}#why-windows-warns-you`}>Why?</a>
      </p>
    </Intro>
  ),
  linux: (
    <Intro picture={<Terminal system="Linux" text={SERVER.commands.linux} />}>
      <h1>{SERVER.name} for Linux</h1>
      <AboutServer />
      <p>
        Paste the command in a terminal, without sudo. There’s <a href="#desktop">a desktop app</a>{" "}
        too.
      </p>
    </Intro>
  ),
  mac: (
    <Intro picture={<HousePicture />}>
      <h1>{SERVER.name} is coming soon to Mac</h1>
      <p className="download-lead">
        Until then, install it on a Windows or Linux computer at home, and use MoneyMap on this Mac
        in the browser.
      </p>
      <OpenMoneyMap />
    </Intro>
  ),
  android: (
    <Intro picture={<PhonePreview />}>
      <h1>{ANDROID_APP.name} for Android</h1>
      <p className="download-lead">Your household’s records, on your phone.</p>
      <a className="btn btn-gold btn-big" href={ANDROID_APP.file}>
        <Icon name="download" /> Download for Android
      </a>
      <p>
        Android 7 or later. Open the file to install it. If Android asks, allow your browser to
        install apps.
      </p>
    </Intro>
  ),
  iphone: (
    <Intro picture={<PhonePreview />}>
      <h1>{ANDROID_APP.name} is coming soon to iPhone</h1>
      <p className="download-lead">Until then, use it in your browser.</p>
      <OpenMoneyMap />
    </Intro>
  ),
};
