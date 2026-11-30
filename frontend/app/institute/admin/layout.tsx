import InstituteWorkspace from "../_components/InstituteWorkspace";
import type { ReactNode } from "react";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <InstituteWorkspace role="institute_admin" noPageHeading>
      {children}
    </InstituteWorkspace>
  );
}
