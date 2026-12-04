'use client';
import * as React from 'react';
import type { CompanySettings, PermissionKey, Profile } from '@/lib/types';
import type { Lookups } from '@/lib/data';
import type { TaskInput } from '@/app/actions/tasks';

export interface ClientSession {
  userId: string;
  profile: Profile;
  permissions: PermissionKey[];
  settings: CompanySettings;
  tz: string;
  isManager: boolean;
}

export type QuickAssignPrefill = Partial<TaskInput> & { client_name?: string };

interface AppContextValue {
  session: ClientSession;
  lookups: Lookups | null;
  can: (p: PermissionKey) => boolean;
  openQuickAssign: (prefill?: QuickAssignPrefill) => void;
}

const AppContext = React.createContext<AppContextValue | null>(null);

export function AppProvider({ value, children }: { value: AppContextValue; children: React.ReactNode }) {
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = React.useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside the app shell');
  return ctx;
}
