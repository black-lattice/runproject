import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useState,
} from "react";
import { ConfigProvider, theme } from "antd";
import zhCN from "antd/locale/zh_CN";
import {
  ACCENT_STORAGE_KEY,
  normalizeAccent,
  APPEARANCE_STORAGE_KEY,
  DEFAULT_FONT_SIZE,
  FONT_SIZE_STORAGE_KEY,
  normalizeFontSize,
  normalizeAppearance,
  readAppearance,
  isDarkAppearance,
} from "@/utils/appearance";

const AppearanceContext = createContext(null);
export const useAppAppearance = () => useContext(AppearanceContext);

// Read the CSS roles so native controls, Tailwind and Ant portals stay in sync.
function readTheme(isDark, fontSize) {
  const styles = getComputedStyle(document.documentElement);
  const color = (name) => `hsl(${styles.getPropertyValue(`--${name}`).trim()})`;
  return {
    algorithm: isDark ? theme.darkAlgorithm : theme.defaultAlgorithm,
    // Ant defaults these solid primary controls to light text. Our dark palette
    // uses a light primary surface, whose matching foreground is dark.
    components: {
      Radio: { buttonSolidCheckedColor: color("primary-foreground") },
      Button: { primaryColor: color("primary-foreground") },
    },
    token: {
      colorPrimary: color("primary"),
      colorInfo: color("primary"),
      colorSuccess: color("success"),
      colorWarning: color("warning"),
      colorError: color("destructive"),
      colorBgBase: color("background"),
      colorBgLayout: color("background"),
      colorBgContainer: color("card"),
      colorBgElevated: color("popover"),
      colorText: color("foreground"),
      colorTextSecondary: color("muted-foreground"),
      colorTextPlaceholder: color("muted-foreground"),
      colorBorder: color("input"),
      colorBorderSecondary: color("border"),
      colorFillTertiary: color("muted"),
      colorPrimaryBg: color("accent"),
      fontFamily: styles.getPropertyValue("--font-sans").trim(),
      fontSize,
      fontSizeSM: fontSize - 1,
      fontWeightStrong: 600,
      lineHeight: 1.6,
      borderRadius: 7,
      controlHeight: Math.max(30, fontSize * 2),
      controlHeightSM: Math.max(26, (fontSize - 1) * 2),
      boxShadow: styles.getPropertyValue("--shadow-popover").trim(),
      boxShadowSecondary: styles.getPropertyValue("--shadow-popover").trim(),
    },
  };
}

export default function AppTheme({ children }) {
  const [preference, setStoredPreference] = useState(() => {
    try {
      return readAppearance(window.localStorage);
    } catch {
      return "system";
    }
  });
  const [accent, setStoredAccent] = useState(() => {
    try {
      return normalizeAccent(window.localStorage.getItem(ACCENT_STORAGE_KEY));
    } catch {
      return "blue";
    }
  });
  const [fontSize, setStoredFontSize] = useState(() => {
    try {
      return normalizeFontSize(window.localStorage.getItem(FONT_SIZE_STORAGE_KEY));
    } catch {
      return DEFAULT_FONT_SIZE;
    }
  });
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  const [saveError, setSaveError] = useState("");
  const [appTheme, setAppTheme] = useState({});
  const isDark = isDarkAppearance(preference, systemDark);
  const save = useCallback((key, next) => {
    try {
      window.localStorage.setItem(key, next);
      setSaveError("");
    } catch {
      setSaveError("本次外观已生效，但无法保存到本机。重新打开后会恢复上次保存的外观。");
    }
  }, []);
  const setPreference = value => {
    const next = normalizeAppearance(value);
    setStoredPreference(next);
    save(APPEARANCE_STORAGE_KEY, next);
  };
  const setAccent = value => {
    const next = normalizeAccent(value);
    setStoredAccent(next);
    save(ACCENT_STORAGE_KEY, next);
  };
  const setFontSize = value => {
    const next = normalizeFontSize(value);
    setStoredFontSize(next);
    save(FONT_SIZE_STORAGE_KEY, String(next));
  };
  useLayoutEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const syncSystem = () => setSystemDark(media.matches);
    const syncStorage = (event) => {
      if (event.storageArea && event.storageArea !== window.localStorage) return;
      if (event.key === ACCENT_STORAGE_KEY || event.key === null) {
        setStoredAccent(normalizeAccent(event.newValue));
        setSaveError("");
      }
      if (event.key === APPEARANCE_STORAGE_KEY || event.key === null) {
        setStoredPreference(normalizeAppearance(event.newValue));
        setSaveError("");
      }
      if (event.key === FONT_SIZE_STORAGE_KEY || event.key === null) {
        setStoredFontSize(normalizeFontSize(event.newValue));
        setSaveError("");
      }
    };
    syncSystem();
    media.addEventListener("change", syncSystem);
    window.addEventListener("storage", syncStorage);
    return () => {
      media.removeEventListener("change", syncSystem);
      window.removeEventListener("storage", syncStorage);
    };
  }, []);
  useLayoutEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
    document.documentElement.dataset.accent = accent;
    // 只调文字层级，保留标题栏、拖动区和侧栏的实际像素尺寸。
    document.documentElement.style.setProperty("--text-body", `${fontSize}px`);
    setAppTheme(readTheme(isDark, fontSize));
  }, [isDark, accent, fontSize]);
  return (
    <AppearanceContext.Provider
      value={{ preference, isDark, setPreference, accent, setAccent, fontSize, setFontSize, saveError }}
    >
      <ConfigProvider locale={zhCN} theme={appTheme}>
        {children}
      </ConfigProvider>
    </AppearanceContext.Provider>
  );
}
