export const PANEL_WIDTH_STORAGE_KEY = "vt_journal_panel_width";
export const PANEL_WIDTH_PROPERTY = "--journal-panel-chosen";
export const PANEL_WIDTH_STEP = 32;

const LARGEST_STORED_WIDTH = 4000;

export type PanelWidthBounds = { min: number; max: number };

export function panelWidthBounds(minWidth: string, maxWidth: string): PanelWidthBounds | null {
  const min = Number.parseFloat(minWidth);
  const max = Number.parseFloat(maxWidth);
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  return { min: Math.round(min), max: Math.round(Math.max(min, max)) };
}

export function parseStoredPanelWidth(value: string | null): number | null {
  if (value === null || value.trim() === "") return null;
  const width = Number(value);
  return Number.isFinite(width) && width > 0 && width <= LARGEST_STORED_WIDTH ? Math.round(width) : null;
}
