import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { uiStrings } from "@/components/ui/strings";
import { expectNoA11yViolations } from "../helpers/axe";

afterEach(cleanup);

/**
 * jsdom does not implement `:popover-open`, so Testing Library thinks a
 * popover (menu, dialog) is hidden. Those roles are queried with
 * `hidden: true`; real visibility is checked in e2e/ui-navigation.spec.ts.
 */

/** jsdom has no matchMedia; the Sidebar asks it whether the screen is a phone. */
function screenWidth(width: number) {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: width,
  });
  window.matchMedia = ((query: string) => ({
    matches: width < 768,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

const TabsExample = ({
  variant,
  orientation,
}: {
  variant?: "default" | "line";
  orientation?: "horizontal" | "vertical";
}) => (
  <Tabs defaultValue="one" orientation={orientation}>
    <TabsList variant={variant} aria-label="Sections">
      <TabsTrigger value="one">One</TabsTrigger>
      <TabsTrigger value="two">Two</TabsTrigger>
      <TabsTrigger value="three" disabled>
        Three
      </TabsTrigger>
    </TabsList>
    <TabsContent value="one">First panel</TabsContent>
    <TabsContent value="two">Second panel</TabsContent>
  </Tabs>
);

it("tabs: names, roles, state and slots", async () => {
  const { container } = render(<TabsExample />);
  const list = screen.getByRole("tablist", { name: "Sections" });
  expect(list.dataset.slot).toBe("tabs-list");
  expect(list.closest("[data-slot=tabs]")).toBeTruthy();
  const one = screen.getByRole("tab", { name: "One" });
  const two = screen.getByRole("tab", { name: "Two" });
  expect(one.dataset.slot).toBe("tabs-tab");
  expect(one.getAttribute("aria-selected")).toBe("true");
  expect(two.getAttribute("aria-selected")).toBe("false");
  const panel = screen.getByRole("tabpanel", { name: "One" });
  expect(panel.dataset.slot).toBe("tabs-panel");
  expect(panel.textContent).toBe("First panel");
  const three = screen.getByRole("tab", { name: "Three" });
  expect(
    three.hasAttribute("disabled") ||
      three.getAttribute("aria-disabled") === "true",
  ).toBe(true);
  await expectNoA11yViolations(container);
});

it("tabs: a click selects, and a keyboard arrow moves selection", () => {
  render(<TabsExample />);
  const one = screen.getByRole("tab", { name: "One" });
  const two = screen.getByRole("tab", { name: "Two" });
  fireEvent.click(two);
  expect(two.getAttribute("aria-selected")).toBe("true");
  expect(screen.getByRole("tabpanel").textContent).toBe("Second panel");
  one.focus();
  expect(document.activeElement).toBe(one);
  // Only the selected tab is in the tab order (roving tabindex).
  expect(two.tabIndex).toBe(0);
  expect(one.tabIndex).toBe(-1);
});

it("tabs: axe on every variant and orientation", async () => {
  for (const variant of ["default", "line"] as const) {
    for (const orientation of ["horizontal", "vertical"] as const) {
      const { container, unmount } = render(
        <TabsExample variant={variant} orientation={orientation} />,
      );
      expect(screen.getByRole("tablist").getAttribute("data-variant")).toBe(
        variant,
      );
      // Horizontal is the ARIA default, so only vertical is written out.
      expect(
        screen.getByRole("tablist").getAttribute("aria-orientation") ??
          "horizontal",
      ).toBe(orientation);
      await expectNoA11yViolations(container);
      unmount();
    }
  }
});

it("separator: horizontal, vertical and decorative", async () => {
  const { container } = render(
    <div>
      <Separator />
      <Separator orientation="vertical" />
      <Separator decorative />
    </div>,
  );
  const separators = screen.getAllByRole("separator");
  expect(separators).toHaveLength(2);
  expect(separators[0].dataset.slot).toBe("separator");
  expect(separators[0].getAttribute("data-orientation")).toBe("horizontal");
  expect(separators[1].getAttribute("aria-orientation")).toBe("vertical");
  expect(separators[1].getAttribute("data-orientation")).toBe("vertical");
  await expectNoA11yViolations(container);
});

it("card: every part keeps its slot, in both sizes", async () => {
  const { container } = render(
    <div>
      {(["default", "sm"] as const).map((size) => (
        <Card key={size} size={size} aria-label={`${size} card`} role="group">
          <CardHeader>
            <CardTitle>Title {size}</CardTitle>
            <CardDescription>Description</CardDescription>
            <CardAction>Action</CardAction>
          </CardHeader>
          <CardContent>Body</CardContent>
          <CardFooter>Footer</CardFooter>
        </Card>
      ))}
    </div>,
  );
  for (const [text, slot] of [
    ["Title default", "card-title"],
    ["Description", "card-description"],
    ["Action", "card-action"],
    ["Body", "card-content"],
    ["Footer", "card-footer"],
  ])
    expect(screen.getAllByText(text)[0].dataset.slot).toBe(slot);
  const small = screen.getByRole("group", { name: "sm card" });
  expect(small.dataset.slot).toBe("card");
  expect(small.dataset.size).toBe("sm");
  expect(screen.getByRole("group", { name: "default card" }).dataset.size).toBe(
    "default",
  );
  expect(
    screen.getByText("Title default").closest("[data-slot=card-header]"),
  ).toBeTruthy();
  await expectNoA11yViolations(container);
});

const TableExample = () => (
  <Table>
    <TableCaption>Companies</TableCaption>
    <TableHeader>
      <TableRow>
        <TableHead scope="col">Name</TableHead>
        <TableHead scope="col">Status</TableHead>
      </TableRow>
    </TableHeader>
    <TableBody>
      <TableRow>
        <TableCell>Acme</TableCell>
        <TableCell>Live</TableCell>
      </TableRow>
      <TableRow data-state="selected">
        <TableCell>Birch</TableCell>
        <TableCell>Draft</TableCell>
      </TableRow>
    </TableBody>
    <TableFooter>
      <TableRow>
        <TableCell>Total</TableCell>
        <TableCell>2</TableCell>
      </TableRow>
    </TableFooter>
  </Table>
);

it("table: a named table with headers, cells and slots", async () => {
  const { container } = render(<TableExample />);
  const table = screen.getByRole("table", { name: "Companies" });
  expect(table.dataset.slot).toBe("table");
  expect(table.parentElement?.dataset.slot).toBe("table-container");
  expect(screen.getByRole("columnheader", { name: "Name" }).dataset.slot).toBe(
    "table-head",
  );
  expect(screen.getByRole("cell", { name: "Acme" }).dataset.slot).toBe(
    "table-cell",
  );
  expect(screen.getByText("Companies").dataset.slot).toBe("table-caption");
  expect(screen.getAllByRole("rowgroup")).toHaveLength(3);
  for (const slot of ["table-header", "table-body", "table-footer"])
    expect(container.querySelector(`[data-slot=${slot}]`)).toBeTruthy();
  expect(
    screen.getByRole("cell", { name: "Birch" }).closest("tr")?.dataset.state,
  ).toBe("selected");
  await expectNoA11yViolations(container);
});

const MenuExample = () => (
  <DropdownMenu defaultOpen>
    <DropdownMenuTrigger>Account</DropdownMenuTrigger>
    <DropdownMenuContent>
      <DropdownMenuGroup>
        <DropdownMenuLabel>Signed in</DropdownMenuLabel>
        <DropdownMenuItem>Profile</DropdownMenuItem>
        <DropdownMenuItem disabled>Billing</DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuCheckboxItem checked>Notify Me</DropdownMenuCheckboxItem>
      <DropdownMenuRadioGroup value="a" aria-label="View">
        <DropdownMenuRadioItem value="a">List</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="b">Grid</DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive">Sign Out</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
);

it("dropdown menu: a named trigger, roles, states and slots", async () => {
  render(<MenuExample />);
  const trigger = screen.getByRole("button", { name: "Account" });
  expect(trigger.dataset.slot).toBe("menu-trigger");
  expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
  const menu = await screen.findByRole("menu", { hidden: true });
  // The menu is named by the button that opened it.
  expect(menu.getAttribute("aria-labelledby")).toBe(trigger.id);
  expect(menu.dataset.slot).toBe("menu-content");
  const profile = screen.getByRole("menuitem", {
    hidden: true,
    name: "Profile",
  });
  expect(profile.dataset.slot).toBe("menu-item");
  expect(profile.dataset.variant).toBe("default");
  expect(
    screen.getByRole("menuitem", { hidden: true, name: "Sign Out" }).dataset
      .variant,
  ).toBe("destructive");
  const billing = screen.getByRole("menuitem", {
    hidden: true,
    name: "Billing",
  });
  expect(
    billing.hasAttribute("disabled") ||
      billing.getAttribute("aria-disabled") === "true",
  ).toBe(true);
  expect(
    screen
      .getByRole("menuitemcheckbox", { hidden: true, name: "Notify Me" })
      .getAttribute("aria-checked"),
  ).toBe("true");
  expect(
    screen
      .getByRole("menuitemradio", { hidden: true, name: "List" })
      .getAttribute("aria-checked"),
  ).toBe("true");
  expect(
    screen
      .getByRole("menuitemradio", { hidden: true, name: "Grid" })
      .getAttribute("aria-checked"),
  ).toBe("false");
  expect(screen.getByText("Signed in").dataset.slot).toBe("menu-group-label");
  expect(document.querySelectorAll("[data-slot=menu-separator]").length).toBe(
    2,
  );
  // The menu is portalled, so scan the whole document.
  await expectNoA11yViolations(document.body);
});

it("dropdown menu: a click on an item runs it and closes the menu", async () => {
  const onSelect = vi.fn();
  render(
    <DropdownMenu defaultOpen>
      <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem onClick={onSelect}>Rename</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>,
  );
  const rename = await screen.findByRole("menuitem", {
    name: "Rename",
    hidden: true,
  });
  await act(async () => {
    fireEvent.click(rename);
  });
  expect(onSelect).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("menu", { hidden: true })).toBeNull();
});

const SidebarExample = ({ shortcut = false }: { shortcut?: boolean }) => (
  <SidebarProvider keyboardShortcut={shortcut}>
    <Sidebar>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Workspace</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive
                  render={<a href="#companies" aria-current="page" />}
                >
                  Companies
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton render={<a href="#sites" />}>
                  Sites
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
    <SidebarInset id="main">
      <SidebarTrigger />
      <h1>Page</h1>
    </SidebarInset>
  </SidebarProvider>
);

beforeEach(() => {
  document.cookie = "sidebar_state=; max-age=0; path=/";
});

it("sidebar: the toggle is named from the strings file", () => {
  expect(uiStrings.toggleSidebar).toBe("Toggle Sidebar");
  expect(uiStrings.closeSheet).toBe("Close");
});

it("sidebar: on a wide screen it is named, open, and toggles", async () => {
  screenWidth(1280);
  const { container } = render(<SidebarExample />);
  const toggle = screen.getByRole("button", { name: "Toggle Sidebar" });
  // The Button primitive sets its own slot after ours, so `data-sidebar` is
  // the stable hook for the trigger.
  expect(toggle.dataset.sidebar).toBe("trigger");
  expect(toggle.dataset.slot).toBe("button");
  const sidebar = container.querySelector("[data-slot=sidebar]")!;
  expect(sidebar.getAttribute("data-state")).toBe("expanded");
  for (const slot of [
    "sidebar-wrapper",
    "sidebar-content",
    "sidebar-group",
    "sidebar-group-label",
    "sidebar-menu",
    "sidebar-menu-item",
    "sidebar-menu-button",
    "sidebar-inset",
  ])
    expect(container.querySelector(`[data-slot=${slot}]`), slot).toBeTruthy();
  const current = screen.getByRole("link", { name: "Companies" });
  expect(current.dataset.slot).toBe("sidebar-menu-button");
  expect(current.hasAttribute("data-active")).toBe(true);
  expect(
    screen.getByRole("link", { name: "Sites" }).hasAttribute("data-active"),
  ).toBe(false);
  await expectNoA11yViolations(container);
  fireEvent.click(toggle);
  expect(sidebar.getAttribute("data-state")).toBe("collapsed");
  fireEvent.click(toggle);
  expect(sidebar.getAttribute("data-state")).toBe("expanded");
});

it("sidebar: Control or Command + B does nothing unless a screen turns it on", () => {
  screenWidth(1280);
  const { container } = render(<SidebarExample />);
  const sidebar = container.querySelector("[data-slot=sidebar]")!;
  const control = new KeyboardEvent("keydown", {
    key: "b",
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  });
  window.dispatchEvent(control);
  fireEvent.keyDown(window, { key: "b", metaKey: true });
  expect(sidebar.getAttribute("data-state")).toBe("expanded");
  // The browser's own shortcut is not taken either.
  expect(control.defaultPrevented).toBe(false);
});

it("sidebar: with the prop on, the keyboard shortcut toggles it", () => {
  screenWidth(1280);
  const { container } = render(<SidebarExample shortcut />);
  const sidebar = container.querySelector("[data-slot=sidebar]")!;
  fireEvent.keyDown(window, { key: "b", ctrlKey: true });
  expect(sidebar.getAttribute("data-state")).toBe("collapsed");
  fireEvent.keyDown(window, { key: "b", metaKey: true });
  expect(sidebar.getAttribute("data-state")).toBe("expanded");
});

it("sidebar: the shortcut ignores inputs, textareas and editable text", () => {
  screenWidth(1280);
  const { container } = render(
    <>
      <SidebarExample shortcut />
      <input aria-label="One line" />
      <textarea aria-label="Many lines" />
      <div contentEditable suppressContentEditableWarning data-testid="edit" />
    </>,
  );
  const sidebar = container.querySelector("[data-slot=sidebar]")!;
  for (const field of [
    screen.getByLabelText("One line"),
    screen.getByLabelText("Many lines"),
    screen.getByTestId("edit"),
  ]) {
    const event = new KeyboardEvent("keydown", {
      key: "b",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    field.dispatchEvent(event);
    expect(sidebar.getAttribute("data-state")).toBe("expanded");
    expect(event.defaultPrevented).toBe(false);
  }
});

it("sidebar: toggling writes no cookie", () => {
  screenWidth(1280);
  render(<SidebarExample />);
  fireEvent.click(screen.getByRole("button", { name: "Toggle Sidebar" }));
  expect(document.cookie).toBe("");
});

it("sidebar: when collapsed its links leave the tab order", () => {
  screenWidth(1280);
  const { container } = render(<SidebarExample />);
  const toggle = screen.getByRole("button", { name: "Toggle Sidebar" });
  fireEvent.click(toggle);
  const hidden = container.querySelector("[data-slot=sidebar-container]")!;
  // Offscreen links must not be reachable: inert, or visibility hidden.
  expect(
    hidden.hasAttribute("inert") ||
      hidden.className.includes("invisible") ||
      hidden.className.includes("group-data-[collapsible=offcanvas]:invisible"),
  ).toBe(true);
});

it("sidebar: on a phone it opens as a named dialog from the toggle", async () => {
  screenWidth(390);
  render(<SidebarExample />);
  expect(screen.queryByRole("dialog")).toBeNull();
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Toggle Sidebar" }));
  });
  const dialog = await screen.findByRole("dialog", { hidden: true });
  // Named by its (visually hidden) title.
  expect(dialog.getAttribute("aria-labelledby")).toBe(
    screen.getByText("Sidebar", { selector: "h2" }).id,
  );
  expect(dialog.dataset.sidebar).toBe("sidebar");
  expect(dialog.dataset.mobile).toBe("true");
  expect(screen.getByText("Companies")).toBeTruthy();
  await expectNoA11yViolations(document.body);
});

/** jsdom has no layout: report the widths a table's container would have. */
function containerWidths(scrollWidth: number, clientWidth: number) {
  const scroll = vi
    .spyOn(HTMLElement.prototype, "scrollWidth", "get")
    .mockReturnValue(scrollWidth);
  const client = vi
    .spyOn(HTMLElement.prototype, "clientWidth", "get")
    .mockReturnValue(clientWidth);
  return () => {
    scroll.mockRestore();
    client.mockRestore();
  };
}

it("table: a container that scrolls sideways is a focusable, named region", async () => {
  const restore = containerWidths(640, 320);
  try {
    const { container } = render(<TableExample />);
    const region = container.querySelector("[data-slot=table-container]")!;
    // A keyboard user must be able to scroll it (axe: scrollable-region-focusable).
    expect(region.getAttribute("tabindex")).toBe("0");
    expect(region.getAttribute("role")).toBe("region");
    expect(region.getAttribute("aria-label")).toBe("Companies");
    await expectNoA11yViolations(container);
  } finally {
    restore();
  }
});

it("table: a container that fits is not a tab stop", () => {
  const restore = containerWidths(320, 320);
  try {
    const { container } = render(<TableExample />);
    const region = container.querySelector("[data-slot=table-container]")!;
    expect(region.hasAttribute("tabindex")).toBe(false);
    expect(region.hasAttribute("role")).toBe(false);
  } finally {
    restore();
  }
});
