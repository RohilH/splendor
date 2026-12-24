import type { ReactNode } from "react";

const PATHS = {
  menu: <path d="M4 7H20M4 12H20M4 17H14" />,
  close: <path d="M6 6 18 18M18 6 6 18" />,
  back: <path d="M14 5 7 12 14 19" />,
  next: <path d="M10 5 17 12 10 19" />,
  soundOn: <path d="M4 9.500V14.500H8L13 19V5L8 9.500ZM16.5 9C18 10.5 18 13.5 16.5 15M19 6.500C22 9.5 22 14.5 19 17.5" />,
  soundOff: <path d="M4 9.500V14.500H8L13 19V5L8 9.500ZM17 9.5 21.5 14.500M21.5 9.5 17 14.5" />,
  log: <path d="M8 6H20M8 12H20M8 18H20M4 6H4.010M4 12H4.010M4 18H4.01" />,
  help: <path d="M12 3A9 9 0 1 0 12 21 9 9 0 0 0 12 3ZM9 9.500C9 7.5 10.5 6.5 12 6.500S15 7.5 15 9.300C15 11.5 12 11.5 12 14M12 17.500V17.51" />,
  undo: <path d="M9 6 4.5 10.5 9 15M5 10.500H14.500A4.5 4.5 0 0 1 14.5 19.500H11" />,
  check: <path d="M5 12.5 10 17.5 19.5 7" />,
  bookmark: <path d="M7 4H17V20L12 16 7 20Z" />,
  bot: <path d="M6 9H18V18H6ZM12 9V5M9.5 13V14M14.5 13V14M3.5 12V15M20.5 12V15M12 4.500V4.51" />,
  person: <path d="M12 11.500A3.75 3.75 0 1 0 12 4 3.75 3.75 0 0 0 12 11.500ZM4.5 20C5 16 8 14.5 12 14.500S19 16 19.5 20" />,
  people: <path d="M9 11A3.25 3.25 0 1 0 9 4.5 3.25 3.25 0 0 0 9 11ZM3 19C3.3 15.5 5.5 14 9 14S14.7 15.5 15 19M16 5C18.5 5 19.5 9.5 16.5 10.800M17.5 14.200C19.8 14.8 21 16.3 21 19" />,
  globe: <path d="M12 3.500A8.5 8.5 0 1 0 12 20.5 8.5 8.5 0 0 0 12 3.500ZM3.5 12H20.500M12 3.500C8 8 8 16 12 20.5 16 16 16 8 12 3.500Z" />,
  lock: <path d="M6 11H18V20H6ZM8.5 11V8A3.5 3.5 0 0 1 15.5 8V11" />,
  link: <path d="M10 14 14 10M8.5 11 6 13.500A3.2 3.2 0 0 0 10.5 18L13 15.500M15.5 13 18 10.500A3.2 3.2 0 0 0 13.5 6L11 8.5" />,
  share: <path d="M12 15V4M8 7.5 12 3.5 16 7.500M6 11.500H5V20H19V11.500H18" />,
  clock: <path d="M12 3.500A8.5 8.5 0 1 0 12 20.5 8.5 8.5 0 0 0 12 3.500ZM12 7.500V12L15 14" />,
  crown: <path d="M4 17.5 3.5 8 8.5 12 12 5.5 15.5 12 20.5 8 20 17.500Z" />,
  plus: <path d="M12 5V19M5 12H19" />,
  leave: <path d="M13 4H5V20H13M10 12H20.500M17 8.5 20.5 12 17 15.5" />,
  skip: <path d="M5 6 13 12 5 18ZM18 6V18" />,
  wifiOff: <path d="M4 4 20 20M8.5 15.500C10.5 13.7 13.5 13.7 15.5 15.500M5 12C6.2 10.9 7.6 10.1 9 9.700M19 12C17 10.2 14.8 9.2 12.5 9.200M12 19V19.01" />,
  cards: <path d="M4 7.5 12.5 5 16.5 18.5 8 21ZM14 4.500H20V16" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

export const Icon = ({ name, className }: { name: IconName; className?: string }) => (
  <svg className={`icon ${className ?? ""}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {PATHS[name]}
  </svg>
);
