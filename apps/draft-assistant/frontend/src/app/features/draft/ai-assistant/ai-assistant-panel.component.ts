import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterRenderEffect,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from "@angular/core";
import { MatButtonModule } from "@angular/material/button";
import { MatChipsModule } from "@angular/material/chips";
import { MatIconModule } from "@angular/material/icon";
import { MatTooltipModule } from "@angular/material/tooltip";
import { AI_SUGGESTIONS } from "../../../core/services/ai/ai-prompts";
import { openAiSettingsDialog } from "../../../shared/components/ai-settings-dialog";
import { DraftStore } from "../draft.store";
import { AiAssistantStore } from "./ai-assistant.store";
import { AiMessageTextComponent } from "./ai-message-text.component";

/** Draft chat UI — used in the desktop sidebar section and the mobile bottom sheet. */
@Component({
  selector: "app-ai-assistant-panel",
  templateUrl: "./ai-assistant-panel.component.html",
  styleUrl: "./ai-assistant-panel.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    MatChipsModule,
    MatIconModule,
    MatTooltipModule,
    AiMessageTextComponent,
  ],
})
export class AiAssistantPanelComponent {
  protected readonly ai = inject(AiAssistantStore);
  private readonly draftStore = inject(DraftStore);
  private readonly injector = inject(Injector);

  /** Show the "AI Assistant" title in the panel header (bottom sheet). */
  readonly showTitle = input(false);
  /** Emitted after a player chip opened the detail drawer. */
  readonly playerSelected = output<string>();

  protected readonly suggestions = AI_SUGGESTIONS;
  protected readonly draft = signal("");

  private readonly messageList = viewChild<ElementRef<HTMLElement>>("messageList");

  protected readonly positionById = computed(
    (): ReadonlyMap<string, string> =>
      new Map(this.draftStore.rows().map((r) => [r.playerId, r.position] as const)),
  );

  protected readonly showTyping = computed(() => {
    const last = this.ai.messages().at(-1);
    return last?.role === "assistant" && last.status === "streaming" && last.text.length === 0;
  });

  constructor() {
    // Keep the newest message in view while streaming.
    afterRenderEffect(() => {
      this.ai.messages();
      const el = this.messageList()?.nativeElement;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }

  protected onInput(event: Event): void {
    this.draft.set((event.target as HTMLTextAreaElement | null)?.value ?? "");
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      this.submit();
    }
  }

  protected submit(): void {
    const question = this.draft().trim();
    if (!question || this.ai.isStreaming()) return;
    this.draft.set("");
    void this.ai.send(question);
  }

  protected ask(question: string): void {
    if (this.ai.isStreaming()) return;
    void this.ai.send(question);
  }

  protected openSettings(): void {
    void openAiSettingsDialog(this.injector);
  }

  protected selectPlayer(playerId: string): void {
    this.draftStore.selectDetailPlayer(playerId);
    this.playerSelected.emit(playerId);
  }
}
