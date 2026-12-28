import { useRef, useState } from "react";
import { flushSync } from "react-dom";

// The search text, and whether its field is open: on phones the field stays
// folded behind an icon until it's used.
export function useSearch() {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  return {
    text,
    setText,
    open,
    field,
    // Rendered synchronously so focusing the field opens the phone keyboard.
    show() {
      flushSync(() => setOpen(true));
      field.current?.focus();
    },
    close() {
      setText("");
      setOpen(false);
    },
  };
}
export type NoteSearch = ReturnType<typeof useSearch>;
