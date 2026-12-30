export const APPEARANCE_STORAGE_KEY = "runproject-appearance";
export const APPEARANCE_MODES = ["system", "light", "dark"];
export function normalizeAppearance(value) {
  return APPEARANCE_MODES.includes(value) ? value : "system";
}
export function readAppearance(storage) {
  try {
    return normalizeAppearance(storage.getItem(APPEARANCE_STORAGE_KEY));
  } catch {
    return "system";
  }
}
export function isDarkAppearance(preference, systemDark) {
  const mode = normalizeAppearance(preference);
  return mode === "dark" || (mode === "system" && Boolean(systemDark));
}

export const ACCENT_STORAGE_KEY = 'runproject-accent';
export const ACCENT_COLORS = [
  { value: 'blue', label: '蓝色', swatch: '#087ffa' },
  { value: 'purple', label: '紫色', swatch: '#a150da' },
  { value: 'pink', label: '粉色', swatch: '#ee5294' },
  { value: 'orange', label: '橙色', swatch: '#fa9024' },
  { value: 'green', label: '绿色', swatch: '#30b65c' },
];

export function normalizeAccent(value) {
  return ACCENT_COLORS.some(color => color.value === value) ? value : 'blue';
}

export const FONT_SIZE_STORAGE_KEY = 'runproject-font-size';
export const FONT_SIZES = [13, 14, 15, 16, 17];
export const DEFAULT_FONT_SIZE = 14;

export function normalizeFontSize(value) {
  return FONT_SIZES.find(size => value === size || value === String(size)) ?? DEFAULT_FONT_SIZE;
}
