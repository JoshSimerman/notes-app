import {
  useLayoutEffect,
  useRef,
  type ButtonHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from "react";
import { X } from "lucide-react";
import { useStable } from "../hooks";

export function IconButton({
  label,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={label}
      title={label}
      {...props}
    >
      {children}
    </button>
  );
}
export function Modal({
  title,
  children,
  onClose,
  onOpen,
  className = "",
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  onOpen?: () => void;
  className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  // Selecting text can end outside the dialog; only a click that also started
  // outside closes it.
  const pressedOutside = useRef(false);
  const isOutside = (e: MouseEvent) => {
    const rect = dialog.current!.getBoundingClientRect();
    return (
      e.target === dialog.current &&
      (e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom)
    );
  };
  const opened = useStable(() => onOpen?.());
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    opened();
    return () => el.close();
  }, [opened]);
  return (
    <dialog
      ref={dialog}
      className={`modal ${className}`}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        pressedOutside.current = isOutside(e);
      }}
      onClick={(e) => {
        if (pressedOutside.current && isOutside(e)) onClose();
      }}
    >
      {children}
    </dialog>
  );
}
export function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <IconButton label="Close" onClick={onClick}>
      <X size={20} />
    </IconButton>
  );
}
