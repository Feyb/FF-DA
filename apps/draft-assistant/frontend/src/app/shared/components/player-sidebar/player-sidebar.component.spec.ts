/// <reference types="jasmine" />

import { BreakpointObserver } from "@angular/cdk/layout";
import { Component, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { of } from "rxjs";

import { PlayerSidebarContentDirective } from "./player-sidebar-content.directive";
import { PlayerSidebarComponent } from "./player-sidebar.component";

@Component({
  imports: [PlayerSidebarContentDirective, PlayerSidebarComponent],
  template: `
    @if (onPage()) {
      <ng-template [appPlayerSidebarContent]="open()" (closed)="open.set(false)">
        <p class="content">Ja'Marr Chase</p>
      </ng-template>
    }
    <app-player-sidebar />
  `,
})
class PageStub {
  readonly onPage = signal(true);
  readonly open = signal(false);
}

describe("PlayerSidebarComponent", () => {
  function render(isPhone: boolean): ComponentFixture<PageStub> {
    TestBed.configureTestingModule({
      providers: [
        { provide: BreakpointObserver, useValue: { observe: () => of({ matches: isPhone }) } },
      ],
    });
    const fixture = TestBed.createComponent(PageStub);
    fixture.detectChanges();
    return fixture;
  }

  function open(fixture: ComponentFixture<PageStub>): HTMLElement {
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function pressEscape(handledByOverlay = false): void {
    const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    if (handledByOverlay) event.preventDefault();
    document.dispatchEvent(event);
  }

  it("opens on the right and keeps the content while it slides out", () => {
    const fixture = render(false);
    const el = open(fixture);
    const sidebar = el.querySelector("[data-slot=sidebar]")!;
    expect(sidebar.getAttribute("data-side")).toBe("right");
    expect(sidebar.getAttribute("data-state")).toBe("expanded");

    fixture.componentInstance.open.set(false);
    fixture.detectChanges();
    expect(sidebar.getAttribute("data-state")).toBe("collapsed");
    expect(el.querySelector(".content")).not.toBeNull();
    expect(el.querySelector("[inert] .content")).not.toBeNull();
  });

  it("has no backdrop and no focus trap on a phone", () => {
    const el = open(render(true));
    expect(el.querySelector("[data-mobile][data-state=open]")).not.toBeNull();
    expect(el.querySelector("[data-slot=sidebar-backdrop]")).toBeNull();
    expect(el.querySelector("[aria-modal]")).toBeNull();
  });

  it("closes on Escape, unless an overlay above it used the key", () => {
    const fixture = render(true);
    open(fixture);
    pressEscape(true);
    expect(fixture.componentInstance.open()).toBeTrue();
    pressEscape();
    expect(fixture.componentInstance.open()).toBeFalse();
  });

  it("closes and drops the content when the page goes away", () => {
    const fixture = render(false);
    const el = open(fixture);
    fixture.componentInstance.onPage.set(false);
    fixture.detectChanges();
    expect(el.querySelector("[data-state=collapsed]")).not.toBeNull();
    expect(el.querySelector(".content")).toBeNull();
  });
});
