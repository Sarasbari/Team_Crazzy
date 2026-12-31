import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px",
          background: "#FAF9F6",
          color: "#141E30",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: 12,
              background: "#141E30",
              color: "#FAF9F6",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 28,
              fontWeight: 700,
            }}
          >
            N
          </div>
          <span style={{ fontSize: 28, fontWeight: 700 }}>NivaranOS</span>
          <span
            style={{
              marginLeft: "auto",
              padding: "8px 18px",
              borderRadius: 9999,
              background: "#F4EDE6",
              color: "#C8430D",
              fontSize: 20,
              fontWeight: 600,
            }}
          >
            Nanded District · Demo
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div style={{ fontSize: 58, fontWeight: 700, lineHeight: 1.1 }}>
            Policy-Governed Grievance Redressal
          </div>
          <div style={{ fontSize: 26, color: "#4D5566", maxWidth: "960px" }}>
            Multilingual voice & text intake, deterministic C001–C030 policy gates,
            cross-language RAG, and auditable dispatch.
          </div>
        </div>

        <div style={{ display: "flex", gap: "20px", fontSize: 20, color: "#141E30" }}>
          <span>Persist-First Intake</span>
          <span>·</span>
          <span>Zero AI Auto-Close</span>
          <span>·</span>
          <span>मराठी · हिंदी · EN</span>
        </div>
      </div>
    ),
    size
  );
}
