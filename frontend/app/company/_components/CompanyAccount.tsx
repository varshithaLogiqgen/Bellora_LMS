"use client";

import { createContext, useContext, type ReactNode } from "react";

type CompanyAccountValue = {
  account: {
    full_name: string;
    email: string;
    avatar_url?: string | null;
  };
  organizationName: string;
  signingOut: boolean;
  signOut: () => Promise<void>;
};

const CompanyAccountContext =
  createContext<CompanyAccountValue | null>(null);

export function CompanyAccountProvider({
  value,
  children,
}: {
  value: CompanyAccountValue;
  children: ReactNode;
}) {
  return (
    <CompanyAccountContext.Provider value={value}>
      {children}
    </CompanyAccountContext.Provider>
  );
}

export function useCompanyAccount() {
  const context = useContext(CompanyAccountContext);

  if (!context) {
    throw new Error(
      "Company dashboard must be inside CompanyAccountProvider",
    );
  }

  return context;
}