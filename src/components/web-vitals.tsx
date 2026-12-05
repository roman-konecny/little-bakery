"use client";

import { useReportWebVitals } from "next/web-vitals";

const metrics = new Set(["LCP", "INP", "CLS"]);

export function WebVitals() {
  useReportWebVitals(metric => {
    if (!metrics.has(metric.name) || Math.random() > 0.1) return;
    const surface = location.pathname === "/" ? "catalog" : location.pathname.startsWith("/pecivo/") ? "product" : null;
    if (!surface) return;
    const params = new URLSearchParams({ name: metric.name, surface, value: metric.value.toFixed(3) });
    navigator.sendBeacon("/api/vitals?" + params);
  });
  return null;
}
