import { type Hill, ringsOf } from "@moneymap/client/look/contours";

const PEAK: Hill = { x: 1040, y: 320, rings: 24, innermost: 190, gap: 46, seed: 0.4 };

/**
 * The home computer in a house on a hill, connected to a browser and a phone. The page shows the browser and the phone
 * below, so landing.css has to keep them where these lines end.
 */
export const Landscape = () => (
  <>
    <WideLandscape />
    <NarrowLandscape />
  </>
);

const DESCRIPTION = "A browser and the mobile app, both connected to your home computer";

const WideLandscape = () => (
  <svg
    className="landscape landscape-wide"
    viewBox="0 0 1440 900"
    role="img"
    aria-label={DESCRIPTION}
  >
    <g fill="none" stroke="#fff" strokeOpacity=".07" strokeWidth="1.3">
      {ringsOf(PEAK).map((path) => (
        <path key={path} d={path} />
      ))}
    </g>
    <circle cx="1040" cy="272" r="164" fill="var(--gold)" />
    <HouseWithServer x={1040} y={350} scale={1.15} />
    <Tree x={890} y={399} scale={0.95} isPale />
    <Tree x={930} y={376} scale={1.2} />
    <Tree x={1158} y={388} scale={1.1} />
    <Tree x={1206} y={417} scale={1.3} isPale />
    <path
      className="hill-back"
      d="M-4000 560H-1200C-900 520-300 710 0 640 170 600 300 636 450 590S680 544 780 474C880 404 936 348 1040 348S1210 434 1300 462 1500 500 1700 486 2200 444 2640 444H5000V880H-4000z"
    />
    <path
      className="hill-middle"
      d="M-4000 640H-1200C-900 600-250 802 0 742 220 690 380 736 560 690S860 566 1040 566 1340 622 1540 612 2100 566 2640 566H5000V880H-4000z"
    />
    <path
      className="hill-front"
      d="M-4000 760H-1200C-900 720-260 850 0 800 260 750 520 812 760 774S1220 700 1440 750 2140 770 2640 770H5000V910H-4000z"
    />
    <g className="landscape-lines" strokeWidth="6" strokeDasharray=".1 14">
      <path d="M1000 418C950 562 570 482 540 650" />
      <path d="M1080 418C1096 502 1200 512 1200 648" />
    </g>
    <g className="landscape-labels" fontSize="17">
      <text x="1040" y="396" textAnchor="middle">
        Your home computer
      </text>
      <text x="566" y="638">
        Any browser
      </text>
      <text x="1178" y="638" textAnchor="end">
        Mobile app
      </text>
    </g>
  </svg>
);

const NarrowLandscape = () => (
  <svg
    className="landscape landscape-narrow"
    viewBox="0 0 390 520"
    role="img"
    aria-label={DESCRIPTION}
  >
    <circle cx="195" cy="146" r="92" fill="var(--gold)" />
    <HouseWithServer x={195} y={184} scale={0.82} />
    <Tree x={108} y={217} scale={0.9} />
    <Tree x={284} y={219} scale={1} isPale />
    <path
      className="hill-back"
      d="M-800 250C-400 210-60 280 30 254 50 248 70 241 90 226 120 204 146 182 195 182S270 206 305 230 440 262 800 230L1200 250V500H-800z"
    />
    <path
      className="hill-middle"
      d="M-800 320C-400 290-60 330 40 326S70 320 130 308 260 284 390 300 700 320 1200 300V500H-800z"
    />
    <path
      className="hill-front"
      d="M-800 408C-400 416-60 398 60 400S140 406 195 406 320 404 390 392 800 402 1200 392V530H-800z"
    />
    <g className="landscape-lines" strokeWidth="5" strokeDasharray=".1 11">
      <path d="M172 228C160 256 110 240 110 270" />
      <path d="M218 228C230 268 252 276 252 318S196 352 196 390" />
    </g>
    <Laptop x={110} y={352} scale={0.8} />
    <g className="landscape-labels" fontSize="14">
      <text x="195" y="215" textAnchor="middle">
        Your home computer
      </text>
      <text x="110" y="379" textAnchor="middle">
        Any browser
      </text>
      <text x="270" y="326">
        Mobile app
      </text>
    </g>
  </svg>
);

interface Placed {
  x: number;
  y: number;
  scale: number;
}

const placeOf = ({ x, y, scale }: Placed) => `translate(${x} ${y}) scale(${scale})`;

// Its walls and the trees' trunks reach below the ground, for the hill in front to cover, because the ground isn't level.
const HouseWithServer = (placed: Placed) => (
  <g transform={placeOf(placed)}>
    <path d="M-62 30V-64L0-116l62 52V30zM30-116h18v40H30z" fill="#fff" />
    <path
      d="M-78-56 0-122l78 66"
      fill="none"
      stroke="#dcefe9"
      strokeWidth="13"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {[-65, -34].map((top) => (
      <g key={top} transform={`translate(-39 ${top})`}>
        <rect width="78" height="25" rx="6" fill="var(--deep)" />
        <circle cx="13" cy="12.5" r="4.5" fill="var(--gold)" />
        <path
          d="M29 12.5h36"
          stroke="#fff"
          strokeOpacity=".45"
          strokeWidth="4"
          strokeLinecap="round"
        />
      </g>
    ))}
  </g>
);

const Tree = ({ isPale, ...placed }: Placed & { isPale?: boolean }) => (
  <g transform={placeOf(placed)}>
    <path d="M0 14v-54" stroke="#a8703f" strokeWidth="5" />
    <ellipse cy="-50" rx="20" ry="30" fill={isPale ? "#57a294" : "#3c8d7f"} />
  </g>
);

const Laptop = (placed: Placed) => (
  <g transform={placeOf(placed)}>
    <rect x="-66" y="-92" width="132" height="86" rx="9" fill="#fff" />
    <rect x="-58" y="-84" width="116" height="70" rx="4" fill="#dcefe9" />
    <path
      d="M-48-28c18-4 22-18 40-18s26-18 56-22"
      fill="none"
      stroke="var(--accent)"
      strokeWidth="4.5"
      strokeLinecap="round"
    />
    <path d="M-84-4H84L75 8H-75z" fill="#d5e8e3" />
  </g>
);
