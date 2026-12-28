import { ExternalLink } from "lucide-react";

// Only http(s) addresses become links; trailing sentence punctuation stays text.
const urlPattern = /https?:\/\/[^\s<>"]+/g;
const punctuation = ".,;:!?'\"";
const opening = "([{";
const closing = ")]}";

function trimUrl(raw: string) {
  // How many more of each bracket close than open: those belong to the
  // surrounding sentence and are dropped from the end.
  const extra = [0, 0, 0];
  for (const char of raw) {
    if (opening.includes(char)) extra[opening.indexOf(char)]--;
    else if (closing.includes(char)) extra[closing.indexOf(char)]++;
  }
  let end = raw.length;
  for (; end > 0; end--) {
    const char = raw[end - 1];
    if (punctuation.includes(char)) continue;
    if (!closing.includes(char) || extra[closing.indexOf(char)]-- <= 0) break;
  }
  const url = raw.slice(0, end);
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? url
      : null;
  } catch {
    return null;
  }
}

export function findLinks(text: string) {
  const links: { url: string; index: number }[] = [];
  for (const match of text.matchAll(urlPattern)) {
    const url = trimUrl(match[0]);
    if (url) links.push({ url, index: match.index });
  }
  return links;
}

export function Linkified({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const { url, index } of findLinks(text)) {
    parts.push(text.slice(last, index));
    parts.push(
      <a
        key={index}
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
      >
        {url}
      </a>,
    );
    last = index + url.length;
  }
  parts.push(text.slice(last));
  return <>{parts}</>;
}

export function LinkChips({ texts }: { texts: string[] }) {
  const urls = [
    ...new Set(texts.flatMap((text) => findLinks(text).map((l) => l.url))),
  ];
  if (!urls.length) return null;
  return (
    <div className="link-chips" aria-label="Links in this note">
      {urls.map((url) => {
        const { hostname, pathname } = new URL(url);
        return (
          <a
            key={url}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            title={url}
          >
            <ExternalLink size={13} aria-hidden="true" />
            <span>
              {hostname.replace(/^www\./, "")}
              {pathname === "/" ? "" : pathname}
            </span>
          </a>
        );
      })}
    </div>
  );
}
