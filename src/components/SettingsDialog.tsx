import { useState } from "react";
import { Download } from "lucide-react";
import { backupDate, type BackupStatus } from "../backupStatus";
import { CloseButton, Modal } from "./Primitives";

export function SettingsDialog({
  noteWidth,
  backup,
  onWidth,
  onClose,
}: {
  noteWidth: number;
  backup: BackupStatus | null;
  onWidth: (width: number) => void;
  onClose: () => void;
}) {
  const [width, setWidth] = useState(noteWidth);
  return (
    <Modal title="Settings" onClose={onClose} className="settings-modal">
      <div className="settings-heading">
        <h2>Settings</h2>
        <CloseButton onClick={onClose} />
      </div>
      <label className="width-setting" htmlFor="note-width">
        <span>
          Note width<output>{width}px</output>
        </span>
        <input
          id="note-width"
          type="range"
          min="240"
          max="440"
          step="20"
          value={width}
          onChange={(e) => setWidth(Number(e.target.value))}
          onPointerUp={() => onWidth(width)}
          onKeyUp={() => onWidth(width)}
        />
      </label>
      <div className="width-preview">
        <div style={{ width: Math.round(width * 0.65) }}>
          <span />
          <span />
          <span />
        </div>
      </div>
      <div className="shortcut-setting">
        <span>Keyboard shortcuts</span>
        <dl>
          <dt>
            <kbd>C</kbd> or <kbd>N</kbd>
          </dt>
          <dd>New note</dd>
          <dt>
            <kbd>/</kbd>
          </dt>
          <dd>Search (Esc clears)</dd>
          <dt>
            <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd>
          </dt>
          <dd>All Notes, Archive, Trash</dd>
          <dt>
            <kbd>Esc</kbd>
          </dt>
          <dd>Close the open note</dd>
        </dl>
      </div>
      <div className="export-setting">
        <div>
          <span>Export notes</span>
          <p>
            Download every note, including archive and trash, as a JSON file.
            {backup?.enabled &&
              (backup.latest
                ? ` Last nightly backup: ${backupDate(backup.latest)}.`
                : " No nightly backup yet.")}
          </p>
        </div>
        <a className="text-button" href="/api/export" download>
          <Download size={17} />
          Download
        </a>
      </div>
    </Modal>
  );
}
