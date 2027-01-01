"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  LayoutDashboard,
  ShoppingBag,
  CalendarDays,
  Clock3,
  Wallet,
  ChartNoAxesCombined,
  HandCoins,
  UsersRound,
  ContactRound,
  Scissors,
  Package,
  Truck,
  PackageOpen,
  Boxes,
  Settings2,
  Search,
  Menu,
  X,
  ChevronRight,
} from "lucide-react";

const icons = {
  overview: LayoutDashboard,
  checkout: ShoppingBag,
  appointments: CalendarDays,
  availability: Clock3,
  finance: Wallet,
  expenses: Wallet,
  profit: ChartNoAxesCombined,
  "sales-report": ChartNoAxesCombined,
  commissions: HandCoins,
  staff: UsersRound,
  customers: ContactRound,
  catalog: Scissors,
  retail: Package,
  suppliers: Truck,
  receiving: PackageOpen,
  stock: Boxes,
  settings: Settings2,
};
type Destination = {
  key: keyof typeof icons;
  href: string;
  label: string;
  group: string;
};
const groups = ["Front desk", "People & services", "Inventory", "Business"];

export function WorkspaceNav({
  capabilities,
  section,
}: {
  capabilities: readonly string[];
  section: string;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const can = (permission: string) => capabilities.includes(permission);
  const links: Destination[] = [];
  function add(
    key: Destination["key"],
    label: string,
    group: number,
    path: string = key,
  ) {
    links.push({
      key,
      label,
      group: groups[group],
      href: path ? "/workspace/" + path : "/workspace",
    });
  }
  add("overview", "Overview", 0, "");
  if (can("checkout:draft")) add("checkout", "Checkout", 0);
  if (can("appointments:read") || can("appointments:read-own"))
    add(
      "appointments",
      can("appointments:read") ? "Calendar" : "My appointments",
      0,
    );
  if (can("appointments:availability"))
    add("availability", "Availability", 0, "appointments/availability");
  if (can("customers:manage")) add("customers", "Customers", 1);
  if (can("staff:manage")) add("staff", "Staff", 1);
  if (can("catalog:read")) {
    add("catalog", "Service catalog", 1);
    add("retail", "Retail catalog", 2);
  }
  if (can("inventory:read")) {
    add("receiving", "Stock receiving", 2);
    add("stock", "Stock history", 2);
  }
  if (can("suppliers:read")) add("suppliers", "Suppliers", 2);
  if (can("expenses:submit")) add("expenses", "My expenses", 3);
  if (can("finance:manage")) {
    add("finance", "Finance", 3);
    add("profit", "Profit and loss", 3, "reports/profit");
    add("sales-report", "Sales report", 3, "reports/sales");
  }
  if (can("commissions:manage") || can("commissions:own"))
    add(
      "commissions",
      can("commissions:manage") ? "Commissions" : "My earnings",
      3,
    );
  if (can("settings:write")) add("settings", "Salon settings", 3);
  const primary = links.slice();
  if (can("checkout:draft"))
    add("checkout", "Posted sales", 0, "checkout?status=posted");
  if (can("inventory:valuation")) {
    add("stock", "Batches & expiry", 2, "stock/batches");
    add("stock", "Service recipes", 2, "stock/recipes");
    add("stock", "Valuation & counts", 2, "stock/valuation");
  }
  if (can("settings:write")) {
    add("settings", "Tax policies", 3, "settings/tax");
    add("settings", "Opening hours", 3, "settings/hours");
  }
  const active = section === "low-stock" ? "stock" : section;
  function open() {
    modal.current?.showModal();
    if (window.matchMedia("(pointer: fine)").matches) search.current?.focus();
  }
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (modal.current?.open) modal.current.close();
        else open();
      }
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);
  const matches = (query.trim() ? links : primary).filter((l) =>
    (l.label + " " + l.group + " " + l.href.slice(10))
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  function navigation(items: Destination[], popup = false) {
    return (
      <nav
        className="workspace-nav"
        aria-label={popup ? "Go to page" : "Staff workspace"}
      >
        {groups.map((group) => {
          const entries = items.filter((l) => l.group === group);
          if (!entries.length) return null;
          return (
            <div key={group}>
              <p className="nav-group-title">{group}</p>
              {entries.map(({ key, label, href }) => {
                const Icon = icons[key];
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={
                      key === active &&
                      primary.some((item) => item.href === href)
                        ? section === "low-stock"
                          ? "location"
                          : "page"
                        : undefined
                    }
                    onClick={popup ? () => modal.current?.close() : undefined}
                  >
                    <Icon aria-hidden size={18} />
                    {label}
                    {active === key &&
                      primary.some((item) => item.href === href) && (
                        <ChevronRight
                          className="nav-pointer"
                          size={15}
                          aria-hidden
                        />
                      )}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>
    );
  }
  return (
    <>
      <button
        className="nav-trigger"
        type="button"
        onClick={open}
        aria-label="Open workspace menu"
        aria-haspopup="dialog"
      >
        <Search size={17} aria-hidden />
        <Menu size={22} aria-hidden />
        <span>Find a page</span>
        <kbd>Ctrl K</kbd>
      </button>
      {navigation(primary)}
      <dialog
        ref={modal}
        className="workspace-dialog"
        aria-label="Workspace menu"
        onClose={() => setQuery("")}
        onClick={(e) => {
          if (e.target === modal.current) modal.current.close();
        }}
      >
        <div className="menu-inner">
          <div className="menu-tools">
            <Search size={18} aria-hidden />
            <input
              ref={search}
              tabIndex={0}
              type="search"
              placeholder="Find a page"
              aria-label="Find a page"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing)
                  modal.current
                    ?.querySelector<HTMLAnchorElement>("nav a")
                    ?.click();
              }}
            />
            <button
              type="button"
              autoFocus
              aria-label="Close menu"
              onClick={() => modal.current?.close()}
            >
              <X size={19} />
            </button>
          </div>
          {matches.length ? (
            navigation(matches, true)
          ) : (
            <p role="status">No matching pages. Try another name.</p>
          )}
        </div>
      </dialog>
    </>
  );
}
