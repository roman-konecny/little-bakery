import { ImageResponse } from "next/og";
import { brandName } from "@/lib/brand";

export const alt = brandName;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return new ImageResponse(
    <div style={{ color: "#3d281b", background: "#f7eee2", width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", border: "26px solid #e4cbb0" }}>
      <div style={{ fontSize: 106, letterSpacing: "-5px" }}>{brandName}</div>
      <div style={{ fontSize: 34, marginTop: 16 }}>Pečivo k vyzvednutí</div>
    </div>, size);
}
