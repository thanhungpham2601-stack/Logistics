import { useRef, useState } from 'react';
import { Palette, Check } from 'lucide-react';
import { THEMES, ThemeName, applyTheme } from '../lib/theme';

interface ThemePickerProps {
  currentTheme: ThemeName;
  onChange: (theme: ThemeName) => void;
}

export default function ThemePicker({ currentTheme, onChange }: ThemePickerProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  function closePicker() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  return (
    <div className="relative" onKeyDown={(event) => {
      if (open && event.key === 'Escape') {
        event.preventDefault();
        closePicker();
      }
    }}>
      <button
        type="button"
        ref={triggerRef}
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-controls="management-theme-options"
        aria-label="Đổi màu giao diện"
        title="Đổi màu giao diện"
        className="management-nav-link management-theme-trigger"
      >
        <Palette size={18} aria-hidden="true" />
        <span className="management-nav-text">Giao diện</span>
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-1" onClick={closePicker} />
          <div id="management-theme-options" className="management-theme-popover" role="group" aria-label="Màu giao diện">
            <p className="mb-3 text-xs font-semibold">Màu giao diện</p>
            <div className="flex flex-wrap gap-2">
              {THEMES.map(({ name, label, swatch }) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => { applyTheme(name); onChange(name); closePicker(); }}
                  aria-label={label}
                  aria-pressed={currentTheme === name}
                  title={label}
                  className="grid size-8 cursor-pointer place-items-center rounded-full text-white"
                  style={{ backgroundColor: swatch }}
                >
                  {currentTheme === name && <Check size={15} aria-hidden="true" />}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
