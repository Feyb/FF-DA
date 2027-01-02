import { computed, Directive, input, signal } from "@angular/core";

import { isProspect } from "../../core/utils/prospect.util";

const CDN = "https://sleepercdn.com";
const FALLBACK =
  "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2280%22 height=%2280%22 viewBox=%220 0 80 80%22%3E%3Crect width=%2280%22 height=%2280%22 rx=%2240%22 fill=%22%23e2e8f0%22/%3E%3Ccircle cx=%2240%22 cy=%2230%22 r=%2214%22 fill=%22%2394a3b8%22/%3E%3Cpath d=%22M18 66c3-12 13-19 22-19s19 7 22 19%22 fill=%22%2394a3b8%22/%3E%3C/svg%3E";

export function avatarUrl(avatarId: string | null | undefined): string | null {
  return avatarId ? `${CDN}/avatars/thumbs/${avatarId}` : null;
}

/** A round player headshot or manager avatar, with a silhouette when Sleeper has no picture. */
@Directive({
  selector: "img[appHeadshot], img[appAvatar]",
  host: {
    class: "shrink-0 rounded-full bg-line-subtle object-cover",
    alt: "",
    loading: "lazy",
    "[src]": "src()",
    "(error)": "failedUrl.set(url())",
  },
})
export class SleeperImageDirective {
  /** A Sleeper player id. */
  readonly appHeadshot = input<string | null>();
  /** A Sleeper avatar id. */
  readonly appAvatar = input<string | null>();

  protected readonly url = computed(() => {
    const playerId = this.appHeadshot();
    return playerId && !isProspect(playerId)
      ? `${CDN}/content/nfl/players/thumb/${playerId}.jpg`
      : avatarUrl(this.appAvatar());
  });
  protected readonly failedUrl = signal<string | null>(null);
  protected readonly src = computed(() => {
    const url = this.url();
    return url && url !== this.failedUrl() ? url : FALLBACK;
  });
}
