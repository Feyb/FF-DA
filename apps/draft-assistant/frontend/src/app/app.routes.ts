import { Routes } from "@angular/router";

export const routes: Routes = [
  { path: "", redirectTo: "home", pathMatch: "full" },
  {
    path: "home",
    loadComponent: () => import("./features/home/home.component").then((m) => m.HomeComponent),
  },
  {
    path: "team",
    loadComponent: () =>
      import("./features/team-view/team-view.component").then((m) => m.TeamViewComponent),
  },
  {
    path: "trades",
    loadComponent: () =>
      import("./features/trades/trades.component").then((m) => m.TradesComponent),
  },
  {
    path: "players",
    loadComponent: () =>
      import("./features/players/players.component").then((m) => m.PlayersComponent),
  },
  {
    path: "draft",
    loadComponent: () => import("./features/draft/draft.component").then((m) => m.DraftComponent),
  },
  {
    path: "mock-draft",
    loadComponent: () =>
      import("./features/mock-draft/mock-draft.component").then((m) => m.MockDraftComponent),
  },
  {
    path: "news",
    loadComponent: () => import("./features/news/news.component").then((m) => m.NewsComponent),
  },
  {
    path: "rankings",
    loadComponent: () =>
      import("./features/my-rankings/my-rankings.component").then((m) => m.MyRankingsComponent),
  },
  {
    path: "waivers",
    loadComponent: () =>
      import("./features/waivers/waivers.component").then((m) => m.WaiversComponent),
  },
];
