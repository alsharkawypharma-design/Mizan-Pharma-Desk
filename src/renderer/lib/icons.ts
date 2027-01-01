import {
  ArrowLeftRight,
  Building2,
  CalendarCheck2,
  CircleX,
  Clock3,
  LogIn,
  PackagePlus,
  Pill,
  ShoppingCart,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';

export const iconRegistry: Record<string, LucideIcon> = {
  ArrowLeftRight,
  Building2,
  CalendarCheck2,
  CircleX,
  Clock3,
  LogIn,
  PackagePlus,
  Pill,
  ShoppingCart,
  TriangleAlert,
};

export function getIcon(name: string): LucideIcon {
  return iconRegistry[name] ?? CircleX;
}
