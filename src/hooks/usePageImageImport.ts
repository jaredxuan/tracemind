import { useEffect, useRef, useState, type DragEvent, type MutableRefObject } from 'react';
import {
  extractImageFilesFromDataTransfer,
  loadDecodedImagesForPage,
  normalizeImportedImageFile,
  type PageReferenceImage,
} from '../core/canvas/index.ts';
import type { ImportPageImageInput } from '../store/canvasImageActions.ts';
import { isEditableEventTarget } from './useCanvasKeyboard.ts';

export interface UsePageImageImportOptions {
  readonly referenceImages: readonly PageReferenceImage[] | undefined;
  readonly importPageImage: (input: ImportPageImageInput) => PageReferenceImage | null;
  readonly onImagesReady: () => void;
}

export interface UsePageImageImportResult {
  readonly decodedCacheRef: MutableRefObject<Map<string, HTMLImageElement>>;
  readonly isDragOverImage: boolean;
  readonly handleDragOver: (event: DragEvent<HTMLDivElement>) => void;
  readonly handleDragLeave: (event: DragEvent<HTMLDivElement>) => void;
  readonly handleDrop: (event: DragEvent<HTMLDivElement>) => void;
}

/**
 * Manages decoded HTMLImageElement caching for page reference images,
 * global Ctrl/Cmd+V screenshot paste, and canvas file drag-and-drop import.
 */
export function usePageImageImport({
  referenceImages,
  importPageImage,
  onImagesReady,
}: UsePageImageImportOptions): UsePageImageImportResult {
  const decodedCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const onReadyRef = useRef(onImagesReady);
  onReadyRef.current = onImagesReady;
  const [isDragOverImage, setIsDragOverImage] = useState(false);

  // Decode any newly attached or switched-page images cleanly into the GPU-ready element cache
  useEffect(() => {
    let cancelled = false;
    if (!referenceImages || referenceImages.length === 0) {
      return;
    }
    void loadDecodedImagesForPage(referenceImages, decodedCacheRef.current).then(() => {
      if (!cancelled) {
        onReadyRef.current();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [referenceImages]);

  // Global clipboard Ctrl/Cmd+V screenshot paste when not focused inside a text input
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      if (
        isEditableEventTarget(event.target) ||
        isEditableEventTarget(document.activeElement)
      ) {
        return;
      }

      const files = extractImageFilesFromDataTransfer(event.clipboardData);
      if (files.length === 0) {
        return;
      }
      event.preventDefault();

      void (async () => {
        for (const file of files) {
          try {
            const normalized = await normalizeImportedImageFile(file);
            importPageImage(normalized);
          } catch {
            // Skip undecodable clipboard entries
          }
        }
      })();
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [importPageImage]);

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    const dt = event.dataTransfer;
    if (!dt) return;
    const hasFiles = Array.from(dt.types ?? []).includes('Files');
    if (!hasFiles) return;
    event.preventDefault();
    dt.dropEffect = 'copy';
    if (!isDragOverImage) {
      setIsDragOverImage(true);
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (event.currentTarget === event.target) {
      setIsDragOverImage(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragOverImage(false);

    const files = extractImageFilesFromDataTransfer(event.dataTransfer);
    if (files.length === 0) {
      return;
    }

    void (async () => {
      for (const file of files) {
        try {
          const normalized = await normalizeImportedImageFile(file);
          importPageImage(normalized);
        } catch {
          // Ignore invalid dropped image files
        }
      }
    })();
  };

  return {
    decodedCacheRef,
    isDragOverImage,
    handleDragOver,
    handleDragLeave,
    handleDrop,
  };
}
