/**
 * How the window is framed, which decides what the top bar has to do:
 *
 * - `drawn`: Windows. There's no system frame, so the top bar is where the
 *   window is dragged from and it has the minimise, maximise and close buttons.
 * - `overlay`: macOS. The title bar is see-through, so the top bar makes room
 *   for the traffic lights and is where the window is dragged from.
 * - `system`: Linux, and the browser preview. The system draws the frame.
 *
 * It matches what the app sets up for each system in `src-tauri/src/frame.rs`.
 */
export type Frame = "drawn" | "overlay" | "system";

function detect(): Frame {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return "system";
  const agent = navigator.userAgent;
  if (agent.includes("Windows")) return "drawn";
  if (agent.includes("Macintosh")) return "overlay";
  return "system";
}

export const frame: Frame = detect();
