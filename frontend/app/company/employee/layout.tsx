import type { ReactNode } from "react";
import BelloraDashboard from "../_components/BelloraDashboard";

export default function EmployeeLayout({ children: _ }: { children: ReactNode }) {
  return <BelloraDashboard role="employee" />;
}
