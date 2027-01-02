/// <reference types="jasmine" />

import { BreakpointObserver } from "@angular/cdk/layout";
import { Component, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter, Router } from "@angular/router";
import { of } from "rxjs";

import { SidePanelContentDirective } from "./side-panel-content.directive";
import { SidePanelComponent } from "./side-panel.component";

@Component({
  imports: [SidePanelContentDirective, SidePanelComponent],
  template: `
    @if (onPage()) {
      <ng-template [appSidePanelContent]="open()" label="Details" (closed)="open.set(false)">
        <p class="content">Ja'Marr Chase</p>
      </ng-template>
      <ng-template
        [appSidePanelContent]="otherOpen()"
        label="Details"
        (closed)="otherOpen.set(false)"
      >
        <p class="other">Manager 2</p>
      </ng-template>
    }
    <app-side-panel />
  `,
})
class PageStub {
  readonly onPage = signal(true);
  readonly open = signal(false);
  readonly otherOpen = signal(false);
}

@Component({ template: "" })
class EmptyPage {}

describe("SidePanelComponent", () => {
  function render(isPhone: boolean): ComponentFixture<PageStub> {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: "team", component: EmptyPage },
          { path: "draft", component: EmptyPage },
        ]),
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

  it("shows one content at a time and closes the one that is replaced", () => {
    const fixture = render(false);
    const el = open(fixture);
    fixture.componentInstance.otherOpen.set(true);
    fixture.detectChanges();
    expect(el.querySelector(".other")).not.toBeNull();
    expect(el.querySelector(".content")).toBeNull();
    expect(fixture.componentInstance.open()).toBeFalse();

    open(fixture);
    expect(el.querySelector(".content")).not.toBeNull();
    expect(fixture.componentInstance.otherOpen()).toBeFalse();
    expect(el.querySelector("[data-state=expanded]")).not.toBeNull();
  });

  it("stays open on the same page and closes on another page", async () => {
    const fixture = render(false);
    const router = TestBed.inject(Router);
    await router.navigateByUrl("/team");
    open(fixture);
    await router.navigateByUrl("/team?week=3#start-sit");
    expect(fixture.componentInstance.open()).toBeTrue();

    await router.navigateByUrl("/draft");
    expect(fixture.componentInstance.open()).toBeFalse();
  });
});
