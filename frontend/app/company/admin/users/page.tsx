"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function UsersPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/company/admin/employees");
  }, [router]);
  return (
    <div style={{ minHeight: "100vh", background: "#f0f5fc", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "Inter, system-ui, sans-serif", color: "#53647f" }}>
      Redirecting…
    </div>
  );
}
