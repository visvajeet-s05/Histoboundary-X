import React from 'react';
import { ResearchProvider, useResearch } from './context/ResearchContext';
import { AppShell } from './components/layout/AppShell';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { SlidesPage } from './features/slides/SlidesPage';
import { ViewerPage } from './features/viewer/ViewerPage';
import { SegmentationPage } from './features/segmentation/SegmentationPage';
import { ReconciliationPage } from './features/reconciliation/ReconciliationPage';
import { BoundariesPage } from './features/boundaries/BoundariesPage';
import { UncertaintyPage } from './features/uncertainty/UncertaintyPage';
import { ExperimentsPage } from './features/experiments/ExperimentsPage';
import { AnalyticsPage } from './features/analytics/AnalyticsPage';
import { ExportsPage } from './features/exports/ExportsPage';

function ModuleRouter() {
  const { activeModule } = useResearch();

  switch (activeModule) {
    case 'dashboard':
      return <DashboardPage />;
    case 'slides':
      return <SlidesPage />;
    case 'viewer':
      return <ViewerPage />;
    case 'segmentation':
      return <SegmentationPage />;
    case 'reconciliation':
      return <ReconciliationPage />;
    case 'boundaries':
      return <BoundariesPage />;
    case 'uncertainty':
      return <UncertaintyPage />;
    case 'experiments':
      return <ExperimentsPage />;
    case 'analytics':
      return <AnalyticsPage />;
    case 'exports':
      return <ExportsPage />;
  }
}

export default function App() {
  return (
    <ResearchProvider>
      <AppShell>
        <ModuleRouter />
      </AppShell>
    </ResearchProvider>
  );
}
