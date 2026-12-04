import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import { ZardSpinnerComponent } from "@/shared/components/spinner";

@Component({
  selector: "app-loading-state",
  templateUrl: "./loading-state.component.html",
  styleUrl: "./loading-state.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ZardSpinnerComponent],
})
export class LoadingStateComponent {
  readonly message = input("Loading…");
  readonly diameter = input(24);
}
