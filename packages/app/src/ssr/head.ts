import { hexToBech32, NostrPrefix } from "@snort/shared"
import { EventKind, NostrLink, RequestBuilder, type TaggedNostrEvent, tryParseNostrLink } from "@snort/system"

import { findTag, getDisplayName } from "@/Utils"

import type { ServerSystem } from "./system"

export interface PageHead {
  path: string
  type?: "profile" | "article"
  title?: string
  description?: string
  image?: string
  published?: string
}

const TitleLength = 80
const DescriptionLength = 200

function clip(text: string | undefined, length: number) {
  const chars = Array.from(text?.replace(/\s+/g, " ").trim() ?? "")
  if (chars.length === 0) return undefined
  return chars.length > length ? `${chars.slice(0, length - 1).join("")}…` : chars.join("")
}

function httpUrl(url: string | undefined) {
  return url && /^https?:\/\//i.test(url) ? url : undefined
}

function isHexId(id: string) {
  return /^[0-9a-f]{64}$/.test(id)
}

function profileHead(system: ServerSystem, pubkey: string): PageHead {
  const profile = system.profile(pubkey)
  return {
    path: `/${hexToBech32(NostrPrefix.PublicKey, pubkey)}`,
    type: "profile",
    title: profile && getDisplayName(profile, pubkey),
    description: clip(profile?.about, DescriptionLength),
    image: httpUrl(profile?.picture),
  }
}

function eventHead(system: ServerSystem, ev: TaggedNostrEvent): PageHead {
  const author = system.profile(ev.pubkey)
  const name = getDisplayName(author, ev.pubkey)
  const isArticle = ev.kind === EventKind.LongFormTextNote
  const heading = isArticle ? findTag(ev, "title") : clip(ev.content, TitleLength)
  const published = Number((isArticle && findTag(ev, "published_at")) || ev.created_at)
  return {
    path: `/${NostrLink.fromEvent({ ...ev, relays: [] }).encode()}`,
    type: "article",
    title: heading ? `${name}: ${heading}` : name,
    description: clip((isArticle && findTag(ev, "summary")) || ev.content, DescriptionLength),
    image: httpUrl(findTag(ev, "image") ?? author?.picture),
    published: new Date((published || ev.created_at) * 1000).toISOString(),
  }
}

export async function pageHead(system: ServerSystem, pathname: string): Promise<PageHead> {
  const [first, second] = pathname.split("/").filter(Boolean)
  const param = first === "e" || first === "p" ? second : second ? undefined : first
  const link = param ? tryParseNostrLink(param, first === "e" ? NostrPrefix.Note : NostrPrefix.PublicKey) : undefined

  if (link?.type === NostrPrefix.PublicKey || link?.type === NostrPrefix.Profile) {
    return isHexId(link.id) ? profileHead(system, link.id) : { path: pathname }
  }
  if (link) {
    const rb = new RequestBuilder("ssr:head")
    rb.withFilter().link(link)
    const [ev] = await system.Fetch(rb)
    if (ev) return eventHead(system, ev)
  }
  return { path: pathname }
}
