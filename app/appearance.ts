import { useLayoutEffect, useState } from "react";

export function useAppearance(): [string, (value:string) => void] {
  const [choice, setChoice] = useState(() => {
    try { return localStorage.getItem("sitesathi-theme") || "system"; }
    catch { return "system"; }
  });
  useLayoutEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme =
        choice === "dark" || (choice === "system" && media.matches) ? "dark" : "light";
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [choice]);
  return [choice, value => {
    try { localStorage.setItem("sitesathi-theme", value); } catch {}
    setChoice(value);
  }];
}
