const base = { width: 16, height: 16, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };

export const IconHash = () => (
  <svg {...base}><path d="M6 2 4.5 14M11.5 2 10 14M2.5 5.5h11.5M2 10.5h11.5" /></svg>
);
export const IconMemory = () => (
  <svg {...base}><rect x="2.5" y="3" width="11" height="10" rx="2" /><path d="M5.5 6.5h5M5.5 9.5h3" /></svg>
);
export const IconChart = () => (
  <svg {...base}><path d="M2.5 13.5h11M4.5 11V8M8 11V4.5M11.5 11V6.5" /></svg>
);
export const IconPin = () => (
  <svg {...base}><path d="M9.5 2.5 13.5 6.5 11 7.5 8.5 10l.5 3-6-6 3 .5L8.5 5z" /><path d="m5.5 10.5-3 3" /></svg>
);
export const IconSend = () => (
  <svg {...base}><path d="M2.5 8 13.5 2.5 11 13.5 8 9z" /><path d="m8 9 5.5-6.5" /></svg>
);
export const IconMenu = () => (
  <svg {...base}><path d="M2.5 4h11M2.5 8h11M2.5 12h11" /></svg>
);
export const IconImage = () => (
  <svg {...base}><rect x="2" y="3" width="12" height="10" rx="1.5" /><circle cx="6" cy="6.5" r="1.2" /><path d="m2.5 12 3.5-3.5 2.5 2.5 2-2 3 3" /></svg>
);
export const IconDiagram = () => (
  <svg {...base}><rect x="1.5" y="2.5" width="5" height="4" rx="1" /><rect x="9.5" y="9.5" width="5" height="4" rx="1" /><path d="M4 6.5v4.5h5.5" /></svg>
);
export const IconDoc = () => (
  <svg {...base}><path d="M4 1.5h5.5L12.5 4.5v10h-8.5z" /><path d="M9.5 1.5v3h3M6 8h4.5M6 10.5h4.5" /></svg>
);
export const IconBroom = () => (
  <svg {...base}><path d="M10.5 1.5 7.5 7.5" /><path d="M5 7.5h5l2 7H3z" /><path d="M6 10.5l-.5 4M9 10.5l.5 4" /></svg>
);
export const IconUp = () => (
  <svg {...base}><path d="M5 14V7.5L8 2.5c1 0 1.6.7 1.4 1.7L9 6.5h3.6c.9 0 1.5.8 1.3 1.6l-1.1 4.6c-.2.8-.8 1.3-1.6 1.3z" /><path d="M5 7.5H2.5V14H5" /></svg>
);
export const IconDown = () => (
  <svg {...base}><path d="M11 2v6.5L8 13.5c-1 0-1.6-.7-1.4-1.7L7 9.5H3.4c-.9 0-1.5-.8-1.3-1.6l1.1-4.6C3.4 2.5 4 2 4.8 2z" /><path d="M11 8.5h2.5V2H11" /></svg>
);
export const IconChats = () => (
  <svg {...base}><path d="M2 3.5h8.5v6H6L3.5 11.5v-2H2z" /><path d="M10.5 6H14v6h-1.5v2L10 12H7" /></svg>
);
export const IconBrain = () => (
  <svg {...base}><circle cx="4" cy="5" r="1.6" /><circle cx="12" cy="4.5" r="1.6" /><circle cx="8" cy="11.5" r="1.8" /><circle cx="12.5" cy="11" r="1.2" /><path d="M5.4 5.6 7 10M10.5 5.2 8.8 9.9M5.6 5h4.8M9.8 11.4h1.5" /></svg>
);
export const IconSearch = () => (
  <svg {...base}><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3.5 3.5" /></svg>
);
export const IconSplit = () => (
  <svg {...base}><rect x="2" y="2.5" width="12" height="11" rx="1" /><path d="M8 2.5v11" /></svg>
);
export const IconClose = () => (
  <svg {...base}><path d="m4 4 8 8M12 4l-8 8" /></svg>
);
export const IconPanel = () => (
  <svg {...base}><rect x="2" y="2.5" width="12" height="11" rx="1" /><path d="M2 9.5h12" /></svg>
);
export const IconPlus = () => (
  <svg {...base}><path d="M8 3v10M3 8h10" /></svg>
);
export const IconSun = () => (
  <svg {...base}><circle cx="8" cy="8" r="2.8" /><path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1" /></svg>
);
export const IconMoon = () => (
  <svg {...base}><path d="M13 9.5A5.5 5.5 0 0 1 6.5 3a5.5 5.5 0 1 0 6.5 6.5z" /></svg>
);
export const IconChevron = ({ aberto }: { aberto: boolean }) => (
  <svg {...base} style={{ transform: aberto ? "rotate(90deg)" : undefined, transition: "transform .1s" }}><path d="m6 4 4 4-4 4" /></svg>
);
export const IconKey = () => (
  <svg {...base}><rect x="1.5" y="4" width="13" height="8" rx="1.5" /><path d="M4 7h1M7 7h1M10 7h2M4.5 9.5h7" /></svg>
);
export const IconCopy = () => (
  <svg {...base}><rect x="5" y="5" width="8.5" height="8.5" rx="1.2" /><path d="M11 5V3.5c0-.6-.4-1-1-1H3.5c-.6 0-1 .4-1 1V10c0 .6.4 1 1 1H5" /></svg>
);
export const IconBook = () => (
  <svg {...base}><path d="M2.5 3.5c2-.8 3.8-.6 5.5.6 1.7-1.2 3.5-1.4 5.5-.6v9c-2-.8-3.8-.6-5.5.6-1.7-1.2-3.5-1.4-5.5-.6z" /><path d="M8 4.1v9" /></svg>
);
