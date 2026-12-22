"use client";

import * as React from "react";

export type SurfaceTheme = "auto" | "light" | "dark";

export function useSurfaceTheme(theme: SurfaceTheme = "auto"): "light" | "dark" {
  const [resolved, setResolved] = React.useState<"light" | "dark">(() =>
    theme === "dark" ? "dark" : "light",
  );

  React.useEffect(() => {
    if (theme === "light" || theme === "dark") {
      setResolved(theme);
      return;
    }

    const detect = () => {
      const root = document.documentElement;
      if (root.classList.contains("dark")) return setResolved("dark");
      if (root.classList.contains("light")) return setResolved("light");
      setResolved(
        window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light",
      );
    };

    detect();

    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", detect);

    const observer = new MutationObserver(detect);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    return () => {
      mq.removeEventListener("change", detect);
      observer.disconnect();
    };
  }, [theme]);

  return resolved;
}
