import type { ReactNode } from "react";
import BelloraDashboard from "../_components/BelloraDashboard";

export default function ManagerLayout({ children: _ }: { children: ReactNode }) {
  return <BelloraDashboard role="manager" />;
}
