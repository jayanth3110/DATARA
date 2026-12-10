import type { ReactNode } from 'react';

export interface DashboardLayoutProps {
  kpis?: ReactNode;
  children: ReactNode;
}

export function DashboardLayout({ kpis, children }: DashboardLayoutProps) {
  return (
    <div className="w-full space-y-4">
      {kpis && (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">{kpis}</div>
      )}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-4">{children}</div>
    </div>
  );
}
