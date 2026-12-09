import type { HomeStats, Place } from "../api";

/** What every widget is drawn from: the figures, the places, and its size on screen. */
export interface WidgetProps {
  stats: HomeStats | null;
  places: Place[];
  box: { width: number; height: number };
}
