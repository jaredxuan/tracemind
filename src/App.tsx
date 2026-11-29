import { useEffect } from 'react';
import { AiPromptBar } from './components/AiPromptBar.tsx';
import { AiScanBar } from './components/AiScanBar.tsx';
import { CanvasViewport } from './components/CanvasViewport.tsx';
import { FloatingToolbar } from './components/FloatingToolbar.tsx';
import {
  FrictionHeatmapLayer,
  FrictionHeatmapToggle,
} from './components/FrictionHeatmapLayer.tsx';
import { PageSwitcher } from './components/PageSwitcher.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import { TraceControlPanel } from './components/TraceControlPanel.tsx';
import { TraceEvaluationHud } from './components/TraceEvaluationHud.tsx';
import { TraceLayer } from './components/TraceLayer.tsx';
import { WorkspaceManagerModal } from './components/WorkspaceManagerModal.tsx';
import { ZoomControlCapsule } from './components/ZoomControlCapsule.tsx';
import { useCanvasStore } from './store/useCanvasStore.ts';

export function App() {
  const isHydrated = useCanvasStore((s) => s.isHydrated);
  const hydrate = useCanvasStore((s) => s.hydrate);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  if (!isHydrated) {
    return (
      <main className="w-screen h-screen flex items-center justify-center bg-stone-50 text-zinc-500 dark:bg-[#0f1117] dark:text-zinc-400">
        <div className="flex items-center gap-2.5 text-sm font-medium">
          <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 animate-pulse" />
          <span>正在恢复 TraceMind 画板...</span>
        </div>
      </main>
    );
  }

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-stone-50 dark:bg-[#0f1117]">
      <CanvasViewport />
      <FrictionHeatmapLayer />
      <TraceLayer />
      <PageSwitcher />
      <TraceEvaluationHud />
      <AiScanBar />
      <TraceControlPanel />
      <ZoomControlCapsule />
      <FrictionHeatmapToggle />

      {/* Unified Centered Bottom Dock: Persistent AI Prompt Bar + Floating Drawing Toolbar */}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-2 w-full max-w-[95vw] pointer-events-none">
        <AiPromptBar />
        <FloatingToolbar />
      </div>

      <WorkspaceManagerModal />
      <SettingsModal />
    </main>
  );
}

export default App;
