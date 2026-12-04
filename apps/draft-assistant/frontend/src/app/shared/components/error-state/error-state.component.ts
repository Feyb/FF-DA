import { ChangeDetectionStrategy, Component, input, output } from "@angular/core";
import { ZardButtonComponent } from "@/shared/components/button";
import { ZardCardComponent } from "@/shared/components/card";

@Component({
  selector: "app-error-state",
  templateUrl: "./error-state.component.html",
  styleUrl: "./error-state.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ZardButtonComponent, ZardCardComponent],
})
export class ErrorStateComponent {
  readonly message = input<string | null>(null);
  readonly retryLabel = input("Retry");
  readonly retry = output<void>();
}
