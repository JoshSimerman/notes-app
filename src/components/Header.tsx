import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  CloudCheck,
  CloudOff,
  LoaderCircle,
  LogOut,
  Menu,
  Plus,
  Search,
  Settings2,
  X,
} from "lucide-react";
import { usePressOutside } from "../hooks";
import type { NoteSearch } from "../useSearch";
import { IconButton } from "./Primitives";

type Actions = { onSettings: () => void; onSignOut: () => void };

// The sticky header: search, New note, sync status, and settings in the top
// row, and the view links (`children`) below it.
export function Header({
  email,
  search,
  syncLabel,
  offline,
  ready,
  signingOut,
  onHome,
  onNew,
  onSettings,
  onSignOut,
  children,
}: Actions & {
  email: string | null;
  search: NoteSearch;
  syncLabel: string;
  offline: boolean;
  ready: boolean;
  signingOut: boolean;
  onHome: () => void;
  onNew: () => void;
  children: ReactNode;
}) {
  return (
    <header className="app-header">
      <div
        className={`header-main ${search.open || search.text ? "searching" : ""}`}
      >
        <a
          href="/"
          className="brand"
          onClick={(e) => {
            e.preventDefault();
            onHome();
          }}
        >
          <img src="/icon.png" alt="" />
          <span>Notes</span>
        </a>
        <IconButton
          label="Search"
          className="icon-button search-toggle"
          onClick={search.show}
        >
          <Search size={20} />
        </IconButton>
        <div className="search-field">
          <IconButton
            label="Close search"
            className="icon-button search-close"
            onClick={search.close}
          >
            <ArrowLeft size={19} />
          </IconButton>
          <Search size={19} className="search-icon" />
          <input
            ref={search.field}
            aria-label="Search notes"
            aria-keyshortcuts="/"
            placeholder="Search your notes"
            value={search.text}
            onChange={(e) => search.setText(e.target.value)}
            onBlur={() => {
              if (!search.text) search.close();
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                search.setText("");
                e.currentTarget.blur();
              }
            }}
          />
          {search.text && (
            <IconButton label="Clear search" onClick={() => search.setText("")}>
              <X size={16} />
            </IconButton>
          )}
        </div>
        <button
          className="primary new-note"
          aria-label="New note"
          aria-keyshortcuts="c n"
          onClick={onNew}
          disabled={!ready || signingOut}
        >
          <Plus size={20} />
          <span>New note</span>
        </button>
        <div className="header-tools">
          <SyncStatus label={syncLabel} offline={offline} />{" "}
          <IconButton
            label="Settings"
            className="icon-button wide-only"
            onClick={onSettings}
          >
            <Settings2 size={20} />
          </IconButton>
          <IconButton
            className="icon-button wide-only"
            label={email ? `Sign out ${email}` : "Sign out"}
            disabled={signingOut}
            onClick={onSignOut}
          >
            {signingOut ? (
              <LoaderCircle size={20} className="spin" />
            ) : (
              <LogOut size={20} />
            )}
          </IconButton>
          <HeaderMenu
            email={email}
            signingOut={signingOut}
            onSettings={onSettings}
            onSignOut={onSignOut}
          />{" "}
        </div>
      </div>

      <div className="header-secondary">{children}</div>
    </header>
  );
}
function SyncStatus({ label, offline }: { label: string; offline: boolean }) {
  return (
    <span
      className={`sync-status ${
        offline ? "offline" : label === "All saved" ? "saved" : ""
      }`}
      role="status"
      title={label}
      aria-label={label}
    >
      {label === "All saved" ? (
        <CloudCheck size={18} />
      ) : label === "Saving" || label === "Loading" ? (
        <LoaderCircle size={17} className="spin" />
      ) : (
        <CloudOff size={18} />
      )}
      {label !== "All saved" && <span>{label}</span>}
    </span>
  );
}
// On a phone, settings and sign out are in this menu instead of the top row.
function HeaderMenu({
  email,
  signingOut,
  onSettings,
  onSignOut,
}: Actions & { email: string | null; signingOut: boolean }) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  usePressOutside(menu, open, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [open]);
  return (
    <div className="header-menu" ref={menu}>
      <IconButton
        label="Menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Menu size={21} />
      </IconButton>
      {open && (
        <div className="menu-popover">
          {email && <span className="menu-email">{email}</span>}
          <button
            onClick={() => {
              setOpen(false);
              onSettings();
            }}
          >
            <Settings2 size={18} />
            Settings
          </button>
          <button
            disabled={signingOut}
            onClick={() => {
              setOpen(false);
              onSignOut();
            }}
          >
            <LogOut size={18} />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
