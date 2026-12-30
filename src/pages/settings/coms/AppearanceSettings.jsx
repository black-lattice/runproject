import { Check } from 'lucide-react';
import { useAppAppearance } from '@/components/AppTheme';
import { ACCENT_COLORS, DEFAULT_FONT_SIZE, FONT_SIZES } from '@/utils/appearance';

const options = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];

function FontSizeSetting() {
  const { fontSize, setFontSize } = useAppAppearance();
  return (
    <div className="font-size-setting">
      <div className="font-size-heading">
        <h3 id="font-size-label">界面字号</h3>
        <button
          type="button"
          disabled={fontSize === DEFAULT_FONT_SIZE}
          onClick={() => setFontSize(DEFAULT_FONT_SIZE)}
        >
          恢复默认
        </button>
      </div>
      <div className="font-size-options" role="radiogroup" aria-labelledby="font-size-label">
        {FONT_SIZES.map(size => (
          <label key={size}>
            <input
              className="sr-only"
              type="radio"
              name="font-size"
              value={size}
              checked={fontSize === size}
              onChange={() => setFontSize(size)}
            />
            <span>{size} px</span>
          </label>
        ))}
      </div>
      <p>所有页面、托盘和内置终端的文字都会随之调整。</p>
    </div>
  );
}

export function AppearanceSettings() {
  const { preference, isDark, setPreference, accent, setAccent, saveError } = useAppAppearance();
  return (
    <section className="appearance-settings" aria-label="外观偏好">
      <h3>界面主题</h3>
      <div className="themes" role="group" aria-label="界面主题">
        {options.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={preference === value}
            onClick={() => setPreference(value)}
          >
            <span className="desk" data-preview={value} aria-hidden="true">
              <i />
              {value === 'system' && <i />}
            </span>
            {label}
          </button>
        ))}
      </div>
      <h3>强调色</h3>
      <div className="swatches" role="group" aria-label="强调色">
        {ACCENT_COLORS.map(({ value, label, swatch }) => (
          <button
            key={value}
            type="button"
            aria-label={label}
            title={label}
            style={{ '--chip': swatch }}
            aria-pressed={accent === value}
            onClick={() => setAccent(value)}
          >
            {accent === value && <Check size={16} aria-hidden />}
          </button>
        ))}
      </div>
      <FontSizeSetting />
      <p className="sr-only" aria-live="polite">
        {preference === 'system' ? '跟随系统，当前为' : '当前为'}
        {isDark ? '深色' : '浅色'}外观。偏好保存在本机。
      </p>
      {saveError && (
        <p className="mt-3 text-warning" role="alert">
          {saveError}
        </p>
      )}
    </section>
  );
}
