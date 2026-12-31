/** The home computer in a house, around the point 325, 150. */
export const House = () => (
  <>
    <circle cx="325" cy="150" r="122" fill="#0f6b62" stroke="#fff" strokeOpacity=".16" />
    <path
      d="M325 62 236 134h20v88h138v-88h20z"
      fill="#fff"
      stroke="#fff"
      strokeWidth="10"
      strokeLinejoin="round"
    />
    <g fill="var(--deep)">
      <rect x="282" y="138" width="86" height="30" rx="7" />
      <rect x="282" y="175" width="86" height="30" rx="7" />
    </g>
    <g fill="var(--gold)">
      <circle cx="298" cy="153" r="5" />
      <circle cx="298" cy="190" r="5" />
    </g>
    <path
      d="M314 153h40M314 190h40"
      stroke="#fff"
      strokeOpacity=".4"
      strokeWidth="4"
      strokeLinecap="round"
    />
  </>
);
