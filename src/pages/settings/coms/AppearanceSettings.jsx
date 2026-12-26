import { Check } from 'lucide-react';
import { useAppAppearance } from '@/components/AppTheme';
import { ACCENT_COLORS } from '@/utils/appearance';

const options = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];

function Desktop({ night = false }) {
  return (
    <span className={night ? 'desktop night' : 'desktop'}>
      <span className="desk-box">
        <i />
      </span>
    </span>
  );
}

export function AppearanceSettings() {
  const { preference, isDark, setPreference, accent, setAccent, saveError } = useAppAppearance();
  return (
    <section className="appearance-settings" aria-label="外观偏好">
      <h3>界面主题</h3>
      <div className="settings-section themes" role="group" aria-label="界面主题">
        {options.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={preference === value}
            onClick={() => setPreference(value)}
          >
            <span className="desk" aria-hidden="true">
              {value !== 'dark' && <Desktop />}
              {value !== 'light' && <Desktop night />}
            </span>
            {label}
          </button>
        ))}
      </div>
      <div className="settings-section settings-row accent-box">
        <h3>强调色</h3>
        <div className="swatches" role="group" aria-label="强调色">
          {ACCENT_COLORS.map(({ value, label, swatch }) => (
            <button
              key={value}
              type="button"
              aria-label={label}
              title={label}
              aria-pressed={accent === value}
              onClick={() => setAccent(value)}
            >
              <span style={{ '--chip': swatch }}>
                {accent === value && <Check size={13} strokeWidth={3} />}
              </span>
            </button>
          ))}
        </div>
      </div>
      <p className="settings-caption" aria-live="polite">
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
