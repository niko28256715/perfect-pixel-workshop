import { useEffect } from "react";

/**
 * SecurityShield: Anti-Copy & Intellectual Property Protection Guard
 * - Blocks right-click context menu (Inspect Element)
 * - Blocks DevTools shortcuts (F12, Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+Shift+C, Ctrl+U, Ctrl+S)
 * - Blocks drag-and-drop cloning of proprietary components
 * - Displays IP & Trade Secret protection warning in developer console
 */
export function SecurityShield({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    // 1. Prevent right-click context menu
    const handleContextMenu = (e: MouseEvent) => {
      // Allow right-click on input and textarea for paste/copy operations
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") {
        return;
      }
      e.preventDefault();
    };

    // 2. Intercept inspection keyboard shortcuts
    const handleKeyDown = (e: KeyboardEvent) => {
      const isMac =
        typeof navigator !== "undefined" && /Mac|iPod|iPhone|iPad/.test(navigator.platform);
      const cmdOrCtrl = isMac ? e.metaKey : e.ctrlKey;

      // F12 (DevTools)
      if (e.key === "F12") {
        e.preventDefault();
        return false;
      }

      // Ctrl/Cmd + Shift + I (Inspect)
      if (cmdOrCtrl && e.shiftKey && (e.key === "I" || e.key === "i")) {
        e.preventDefault();
        return false;
      }

      // Ctrl/Cmd + Shift + J (Console)
      if (cmdOrCtrl && e.shiftKey && (e.key === "J" || e.key === "j")) {
        e.preventDefault();
        return false;
      }

      // Ctrl/Cmd + Shift + C (Element selector)
      if (cmdOrCtrl && e.shiftKey && (e.key === "C" || e.key === "c")) {
        e.preventDefault();
        return false;
      }

      // Ctrl/Cmd + U (View Page Source)
      if (cmdOrCtrl && (e.key === "U" || e.key === "u")) {
        e.preventDefault();
        return false;
      }

      // Ctrl/Cmd + S (Save Page)
      if (cmdOrCtrl && (e.key === "S" || e.key === "s")) {
        e.preventDefault();
        return false;
      }
      return undefined;
    };

    // 3. Disable image and element dragging
    const handleDragStart = (e: DragEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName !== "INPUT" && target.tagName !== "TEXTAREA") {
        e.preventDefault();
      }
    };

    // 4. IP protection notice in console
    if (typeof window !== "undefined") {
      console.log(
        "%c🔒 NIKO PROPRIETARY SYSTEM PROTECTED",
        "color: #3b82f6; font-size: 16px; font-weight: bold;",
      );
      console.log(
        "%cProprietary AI playbooks, telemetry formulas, and voice models are trade-secret protected under 18 U.S.C. § 1836. Unauthorized scraping, extraction, or replication is prohibited.",
        "color: #94a3b8; font-size: 11px;",
      );
    }

    document.addEventListener("contextmenu", handleContextMenu);
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("dragstart", handleDragStart);

    return () => {
      document.removeEventListener("contextmenu", handleContextMenu);
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("dragstart", handleDragStart);
    };
  }, []);

  return <div className="select-none min-h-screen">{children}</div>;
}
