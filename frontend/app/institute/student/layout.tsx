import InstituteWorkspace from "../_components/InstituteWorkspace";
import type { ReactNode } from "react";
import { Suspense } from "react";

export default function StudentLayout({ children }: { children: ReactNode }) {
  return (
    <InstituteWorkspace role="student" noPageHeading>
      {children}
    </InstituteWorkspace>
  );
}
