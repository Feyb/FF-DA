// ── Raw ESPN JSON (site.api.espn.com, undocumented public API) ────────────────

export interface EspnNewsCategory {
  type?: string;
  athleteId?: number | string;
  teamId?: number | string;
  description?: string;
}

export interface EspnNewsImage {
  url?: string;
  width?: number;
  height?: number;
}

export interface EspnNewsArticle {
  id?: number | string;
  dataSourceIdentifier?: string;
  type?: string;
  headline?: string;
  description?: string;
  published?: string;
  lastModified?: string;
  premium?: boolean;
  images?: EspnNewsImage[];
  categories?: EspnNewsCategory[];
  links?: { web?: { href?: string }; mobile?: { href?: string } };
}

export interface EspnNewsResponse {
  header?: string;
  articles?: EspnNewsArticle[];
}

export interface EspnScoreboardEvent {
  id?: string;
  date?: string;
  status?: { type?: { state?: string } };
}

export interface EspnScoreboardResponse {
  events?: EspnScoreboardEvent[];
}

// ── App model ─────────────────────────────────────────────────────────────────

/** One normalized news article. Player ids are Sleeper ids, teams Sleeper abbreviations. */
export interface NewsItem {
  id: string;
  source: "espn";
  headline: string;
  description: string;
  /** Epoch ms. */
  published: number;
  url: string | null;
  imageUrl: string | null;
  playerIds: string[];
  teams: string[];
  type: string;
}
