import type { NavIconName } from "./components/nav-icon";

export interface NavLink {
  path: string;
  label: string;
  icon: NavIconName;
  /**
   * Shown directly in the mobile bottom nav. Everything else goes into its
   * "More" menu (the bottom nav holds at most 5 items: 4 primary + More).
   * The desktop sidebar always lists every link.
   */
  primary?: boolean;
}

export const NAV_LINKS: NavLink[] = [
  { path: "/home", label: "Home", icon: "home", primary: true },
  { path: "/team", label: "Team", icon: "team", primary: true },
  { path: "/trades", label: "Trades", icon: "trade" },
  { path: "/players", label: "Players", icon: "players", primary: true },
  { path: "/draft", label: "Draft", icon: "football", primary: true },
  { path: "/mock-draft", label: "Mock", icon: "mock" },
  { path: "/waivers", label: "Waivers", icon: "waivers" },
];

/** Bottom-nav items shown directly (max 4, the 5th slot is "More"). */
export const BOTTOM_NAV_PRIMARY_LINKS: NavLink[] = NAV_LINKS.filter((l) => l.primary);

/** Bottom-nav "More" menu links. */
export const BOTTOM_NAV_MORE_LINKS: NavLink[] = NAV_LINKS.filter((l) => !l.primary);
