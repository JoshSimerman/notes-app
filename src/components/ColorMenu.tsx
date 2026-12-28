import { useRef, useState } from "react";
import { Check, Palette } from "lucide-react";
import { colorPalette, inkColor } from "../../shared/notes";
import { usePressOutside } from "../hooks";

export function ColorMenu({
  color: selected,
  onPick,
}: {
  color: string;
  onPick: (color: string) => void;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  usePressOutside(menu, open, () => {
    if (menu.current) menu.current.open = false;
  });
  return (
    <details
      className="color-menu"
      ref={menu}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      onKeyDown={(e) => {
        // Escape closes the palette rather than the whole note.
        if (e.key === "Escape" && e.currentTarget.open) {
          e.preventDefault();
          e.currentTarget.open = false;
        }
      }}
    >
      <summary
        className="icon-button"
        title="Note color"
        aria-label="Note color"
      >
        <Palette size={20} />
      </summary>
      <div className="color-popover">
        <span>Note color</span>
        <div className="swatches">
          {colorPalette.map(({ name, color }) => (
            <button
              type="button"
              key={color}
              aria-label={name}
              title={name}
              aria-pressed={selected === color}
              style={{ background: color }}
              onClick={() => {
                onPick(color);
                menu.current!.open = false;
              }}
            >
              {selected === color && (
                <Check size={16} color={inkColor(color)} />
              )}
            </button>
          ))}
        </div>
        <label className="custom-color">
          Custom color
          <input
            type="color"
            aria-label="Custom color"
            value={selected}
            onChange={(e) => onPick(e.target.value)}
          />
        </label>
      </div>
    </details>
  );
}
