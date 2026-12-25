import { ImageResponse } from "next/og"
import { getAllPartnerSlugs, getPartnerBySlug } from "@/lib/partners/registry"
import {
  FUMU_INK_COLOR,
  FUMU_INK_PATH,
  FUMU_SUN_COLOR,
  FUMU_SUN_PATH,
} from "@/lib/partners/fumu-logo-data"

export const alt = "Fumu Coffee · Kaohsiung Late-Night Spatial Guide | Tabiji"
export const size = {
  width: 1200,
  height: 630,
}
export const contentType = "image/png"

export function generateStaticParams() {
  return getAllPartnerSlugs().map((slug) => ({ slug }))
}

export default async function PartnerOpenGraphImage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const partner = getPartnerBySlug(slug)
  const nameEn = partner?.nameEn ?? "Tabiji Partner"
  const addressEn =
    partner?.addressEn ?? "No. 18, Ln. 205, Fuxing 1st Rd., Kaohsiung"
  const displayUrl = `tabijiapp.com/pt/${partner?.slug ?? "fumu"}`
  const isFumu = (partner?.slug ?? slug) === "fumu"

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          backgroundColor: "#F6F5EE",
          padding: "32px",
          fontFamily: "sans-serif",
        }}
      >
        {/* Outer editorial frame (#0B3026) */}
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            border: "2px solid #0B3026",
            padding: "10px",
          }}
        >
          {/* Inner hairline frame */}
          <div
            style={{
              width: "100%",
              height: "100%",
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              border: "1px solid rgba(11, 48, 38, 0.24)",
              padding: "54px 72px",
              gap: "64px",
            }}
          >
            {/* Left: Official Fumu sunset-over-waves vector emblem */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: "300px",
                height: "300px",
                flexShrink: 0,
              }}
            >
              {isFumu ? (
                <svg
                  width="290"
                  height="290"
                  viewBox="0 0 100 100"
                  fill="none"
                >
                  <path d={FUMU_SUN_PATH} fill={FUMU_SUN_COLOR} />
                  <path
                    d={FUMU_INK_PATH}
                    fill={FUMU_INK_COLOR}
                    fillRule="evenodd"
                  />
                </svg>
              ) : (
                <div
                  style={{
                    width: "220px",
                    height: "220px",
                    border: "2px solid #0B3026",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: "48px",
                    color: "#0B3026",
                  }}
                >
                  TABIJI
                </div>
              )}
            </div>

            {/* Vertical hairline divider */}
            <div
              style={{
                width: "1px",
                height: "340px",
                backgroundColor: "rgba(28, 27, 24, 0.16)",
                display: "flex",
              }}
            />

            {/* Right: Calm editorial typography + minimal Lane 205 mark */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                flex: 1,
                height: "340px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <div
                  style={{
                    fontSize: "18px",
                    letterSpacing: "4px",
                    color: "#0B3026",
                    fontWeight: 600,
                  }}
                >
                  TABIJI × FUMU
                </div>
                <div
                  style={{
                    fontSize: "16px",
                    letterSpacing: "2px",
                    color: "#625E56",
                  }}
                >
                  KAOHSIUNG
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "16px",
                }}
              >
                <div
                  style={{
                    fontSize: "66px",
                    fontWeight: 500,
                    color: "#1C1B18",
                    lineHeight: 1.08,
                    letterSpacing: "-1px",
                  }}
                >
                  {nameEn}
                </div>
                <div
                  style={{
                    fontSize: "24px",
                    color: "#625E56",
                    lineHeight: 1.4,
                  }}
                >
                  Late-Night Alley Coffee · Walk & Spatial Guide
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "14px",
                  borderTop: "1px solid rgba(28, 27, 24, 0.16)",
                  paddingTop: "20px",
                }}
              >
                <div
                  style={{
                    fontSize: "20px",
                    color: "#1C1B18",
                  }}
                >
                  {addressEn}
                </div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <div
                    style={{
                      fontSize: "19px",
                      color: "#0B3026",
                      letterSpacing: "1px",
                    }}
                  >
                    {displayUrl}
                  </div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                    }}
                  >
                    <div
                      style={{
                        width: "10px",
                        height: "10px",
                        borderRadius: "9999px",
                        backgroundColor: "#B4532A",
                      }}
                    />
                    <div
                      style={{
                        fontSize: "16px",
                        color: "#625E56",
                        letterSpacing: "1px",
                      }}
                    >
                      ZH · EN · JA · KO
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    ),
    {
      ...size,
    }
  )
}
