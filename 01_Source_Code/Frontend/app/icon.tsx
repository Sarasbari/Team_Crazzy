import { ImageResponse } from "next/og";

export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#141E30",
          color: "#FAF9F6",
          borderRadius: "8px",
          fontSize: 18,
          fontWeight: 700,
          borderBottom: "4px solid #C8430D",
        }}
      >
        N
      </div>
    ),
    size
  );
}
