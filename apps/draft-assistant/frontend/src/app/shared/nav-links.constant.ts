import type { NavIconName } from "./components/nav-icon";

export type NavGroup = "main" | "tools";

export interface NavLink {
  path: string;
  label: string;
  icon: NavIconName;
  /** Sidebar section: "main" (top, unlabelled) or "tools" (labelled "Tools"). */
  group: NavGroup;
}

export const NAV_LINKS: NavLink[] = [
  { path: "/home", label: "Home", icon: "home", group: "main" },
  { path: "/team", label: "Team", icon: "team", group: "main" },
  { path: "/players", label: "Players", icon: "players", group: "main" },
  { path: "/draft", label: "Draft", icon: "football", group: "main" },
  { path: "/news", label: "News", icon: "news", group: "main" },
  { path: "/trades", label: "Trades", icon: "trade", group: "tools" },
  { path: "/mock-draft", label: "Mock", icon: "mock", group: "tools" },
  { path: "/waivers", label: "Waivers", icon: "waivers", group: "tools" },
  { path: "/rankings", label: "Rankings", icon: "rankings", group: "tools" },
];

export const MAIN_NAV_LINKS: NavLink[] = NAV_LINKS.filter((l) => l.group === "main");
export const TOOLS_NAV_LINKS: NavLink[] = NAV_LINKS.filter((l) => l.group === "tools");

/** Page title for a router URL (longest matching nav path), used by the site header. */
export function navTitleForUrl(url: string): string {
  const path = url.split(/[?#]/)[0];
  const match = NAV_LINKS.filter((l) => path === l.path || path.startsWith(`${l.path}/`)).sort(
    (a, b) => b.path.length - a.path.length,
  )[0];
  return match?.label ?? "Draft Assistant";
}
