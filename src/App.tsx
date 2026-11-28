import { useEffect } from 'react';
import { CanvasViewport } from './components/CanvasViewport.tsx';
import { FloatingToolbar } from './components/FloatingToolbar.tsx';
import { PageSwitcher } from './components/PageSwitcher.tsx';
import { SaveStatusIndicator } from './components/SaveStatusIndicator.tsx';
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
      <PageSwitcher />
      <SaveStatusIndicator />
      <FloatingToolbar />
    </main>
  );
}

export default App;
