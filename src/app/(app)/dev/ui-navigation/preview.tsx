"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import { Separator } from "@/components/ui/separator";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const COMPANIES = [
  { name: "Acme Bakery", status: "Live", sites: 3, updated: "2026-12-20" },
  { name: "Birch Studio", status: "Draft", sites: 1, updated: "2026-12-18" },
  {
    name: "Cedar Plumbing",
    status: "In Review",
    sites: 2,
    updated: "2026-12-12",
  },
] as const;

function Panels({ variant }: { variant: "default" | "line" }) {
  return (
    <Tabs defaultValue="overview">
      <TabsList variant={variant} aria-label={`${variant} sections`}>
        <TabsTrigger value="overview">Overview</TabsTrigger>
        <TabsTrigger value="pages">Pages</TabsTrigger>
        <TabsTrigger value="history">History</TabsTrigger>
        <TabsTrigger value="export" disabled>
          Export
        </TabsTrigger>
      </TabsList>
      <TabsContent value="overview">Overview panel ({variant}).</TabsContent>
      <TabsContent value="pages">Pages panel ({variant}).</TabsContent>
      <TabsContent value="history">History panel ({variant}).</TabsContent>
    </Tabs>
  );
}

function AccountMenu() {
  const [notify, setNotify] = React.useState(true);
  const [view, setView] = React.useState("list");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" />}>
        Account Menu
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuGroup>
          <DropdownMenuLabel>Signed in</DropdownMenuLabel>
          <DropdownMenuItem>Profile</DropdownMenuItem>
          <DropdownMenuItem disabled>Billing</DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem checked={notify} onCheckedChange={setNotify}>
          Notify Me
        </DropdownMenuCheckboxItem>
        <DropdownMenuRadioGroup
          value={view}
          onValueChange={setView}
          aria-label="View"
        >
          <DropdownMenuRadioItem value="list">List</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="grid">Grid</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive">Sign Out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function NavigationPreview() {
  return (
    <SidebarProvider keyboardShortcut>
      <Sidebar>
        <SidebarHeader className="px-4 py-3 font-medium">
          Webdesigner
        </SidebarHeader>
        <SidebarContent>
          <nav aria-label="Main">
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
                  <SidebarMenuItem>
                    <SidebarMenuButton render={<a href="#reviews" />}>
                      Reviews
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </nav>
        </SidebarContent>
      </Sidebar>
      <SidebarInset id="main" className="gap-6 p-4">
        <div className="flex items-center gap-2">
          <SidebarTrigger />
          <h1>Navigation and Data Preview</h1>
        </div>
        <Panels variant="default" />
        <Panels variant="line" />
        <Separator />
        <Card className="max-w-xl">
          <CardHeader>
            <CardTitle>Cedar Plumbing</CardTitle>
            <CardDescription>Two sites, one in review.</CardDescription>
            <CardAction>
              <AccountMenu />
            </CardAction>
          </CardHeader>
          <CardContent>Last edited on 2026-12-12.</CardContent>
          <CardFooter>
            <Button variant="outline" size="sm">
              Open Company
            </Button>
          </CardFooter>
        </Card>
        <Table>
          <TableCaption>Companies and their sites</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Company</TableHead>
              <TableHead scope="col">Status</TableHead>
              <TableHead scope="col">Sites</TableHead>
              <TableHead scope="col">Last Updated</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {COMPANIES.map((company, index) => (
              <TableRow
                key={company.name}
                data-state={index === 1 ? "selected" : undefined}
              >
                <TableCell>{company.name}</TableCell>
                <TableCell>{company.status}</TableCell>
                <TableCell>{company.sites}</TableCell>
                <TableCell>{company.updated}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell>Total</TableCell>
              <TableCell />
              <TableCell>6</TableCell>
              <TableCell />
            </TableRow>
          </TableFooter>
        </Table>
      </SidebarInset>
    </SidebarProvider>
  );
}
