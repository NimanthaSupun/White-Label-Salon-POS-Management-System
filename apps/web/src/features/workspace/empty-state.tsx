import {
  CalendarDays,
  Users,
  Truck,
  PackageOpen,
  Boxes,
  ShoppingBag,
} from "lucide-react";
import type { ReactNode } from "react";
const icons = {
  appointments: CalendarDays,
  customers: Users,
  suppliers: Truck,
  receiving: PackageOpen,
  stock: Boxes,
  checkout: ShoppingBag,
};
export function EmptyState({
  kind,
  children,
}: {
  kind: keyof typeof icons;
  children: ReactNode;
}) {
  const Icon = icons[kind];
  return (
    <div className="workspace-empty">
      <Icon aria-hidden size={46} />
      <p>{children}</p>
    </div>
  );
}
