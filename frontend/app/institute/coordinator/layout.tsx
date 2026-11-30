import InstituteWorkspace from "../_components/InstituteWorkspace";
import type { ReactNode } from "react";

export default function CoordinatorLayout({ children }: { children: ReactNode }) {
  return (
    <InstituteWorkspace role="coordinator" noPageHeading>
      {children}
    </InstituteWorkspace>
  );
}
