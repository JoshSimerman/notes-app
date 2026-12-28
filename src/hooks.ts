import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

// The latest value, for code that outlives the render it started in.
export function useLatest<T>(value: T) {
  const latest = useRef(value);
  useLayoutEffect(() => {
    latest.current = value;
  });
  return latest;
}
// A function that keeps the same identity but always runs its latest version.
export function useStable<Args extends unknown[], Result>(
  run: (...args: Args) => Result,
) {
  const latest = useLatest(run);
  return useCallback((...args: Args) => latest.current(...args), [latest]);
}
// Today's date, changing at midnight or when the app is next looked at.
export function useToday() {
  const [today, setToday] = useState(() => new Date());
  useEffect(() => {
    const refresh = () =>
      setToday((shown) => {
        const now = new Date();
        return now.toDateString() === shown.toDateString() ? shown : now;
      });
    const timer = setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return today;
}
// Calls back on a press outside the element, while `active`.
export function usePressOutside(
  element: React.RefObject<HTMLElement | null>,
  active: boolean,
  onPress: () => void,
) {
  const press = useStable(onPress);
  useEffect(() => {
    if (!active) return;
    const listener = (e: PointerEvent) => {
      if (!element.current?.contains(e.target as Node)) press();
    };
    document.addEventListener("pointerdown", listener);
    return () => document.removeEventListener("pointerdown", listener);
  }, [element, active, press]);
}
// A value that clears itself after a while.
export function useTemporary<T>(duration: number) {
  const [value, setValue] = useState<T | null>(null);
  useEffect(() => {
    if (value === null) return;
    const timer = setTimeout(() => setValue(null), duration);
    return () => clearTimeout(timer);
  }, [value, duration]);
  return [value, setValue] as const;
}
