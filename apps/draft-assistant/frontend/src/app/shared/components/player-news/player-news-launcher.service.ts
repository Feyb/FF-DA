import { Injectable, signal } from "@angular/core";

@Injectable({ providedIn: "root" })
export class PlayerNewsLauncherService {
  private readonly openId = signal<string | null>(null);
  readonly playerId = this.openId.asReadonly();

  open(playerId: string): void {
    this.openId.set(playerId);
  }

  close(): void {
    this.openId.set(null);
  }
}
