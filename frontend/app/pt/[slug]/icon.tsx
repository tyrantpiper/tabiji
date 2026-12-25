import { ImageResponse } from "next/og"
import { getAllPartnerSlugs } from "@/lib/partners/registry"
import {
  FUMU_INK_COLOR,
  FUMU_INK_PATH,
  FUMU_SUN_COLOR,
  FUMU_SUN_PATH,
} from "@/lib/partners/fumu-logo-data"

export const size = {
  width: 64,
  height: 64,
}
export const contentType = "image/png"

export function generateStaticParams() {
  return getAllPartnerSlugs().map((slug) => ({ slug }))
}

export default async function PartnerIcon({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const isFumu = slug === "fumu"

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#F6F5EE",
          borderRadius: "12px",
        }}
      >
        {isFumu ? (
          <svg width="54" height="54" viewBox="0 0 100 100" fill="none">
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
              fontSize: "28px",
              fontWeight: 700,
              color: "#0B3026",
            }}
          >
            T
          </div>
        )}
      </div>
    ),
    {
      ...size,
    }
  )
}
