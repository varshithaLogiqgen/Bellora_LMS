import InstituteWorkspace from "../_components/InstituteWorkspace";
import type { ReactNode } from "react";

export default function TeacherLayout({ children }: { children: ReactNode }) {
  return (
    <InstituteWorkspace role="teacher" noPageHeading>
      {children}
    </InstituteWorkspace>
  );
}
