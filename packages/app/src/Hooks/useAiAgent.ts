import { useRef, useCallback, useEffect } from "react"
import {
  Agent,
  Runner,
  tool,
  setTracingDisabled,
  OpenAIChatCompletionsModel,
  type ModelProvider,
  RunItemStreamEvent,
  type RunToolCallItem,
  type RunToolCallOutputItem,
  type Session,
  MemorySession,
} from "@openai/agents"
import OpenAI from "openai"
import { z } from "zod"
import { RequestBuilder, type ReqFilter, type UserMetadata, NostrLink, tryParseNostrLink } from "@snort/system"
import { SnortSystemPrompt } from "@/Agent/system-prompt"
import useEventPublisher from "./useEventPublisher"
import { useMentionSearch } from "./useProfileSearch"
import usePreferences from "./usePreferences"
import { hexToBech32, NostrPrefix } from "@snort/shared"

const hexList = z.array(z.string()).nullish()
const NostrFilterSchema = z.object({
  ids: hexList,
  authors: hexList,
  kinds: z.array(z.number()).nullish(),
  "#e": hexList,
  "#p": hexList,
  "#t": z.array(z.string()).nullish(),
  "#a": z.array(z.string()).nullish(),
  "#d": z.array(z.string()).nullish(),
  search: z.string().nullish(),
  since: z.number().nullish(),
  until: z.number().nullish(),
  limit: z.number().nullish(),
  relays: z.array(z.string()).nullish(),
})

class CustomModelProvider implements ModelProvider {
  private client: OpenAI
  private modelName: string

  constructor(apiUrl: string, apiKey: string | undefined, modelName: string) {
    this.client = new OpenAI({
      apiKey: apiKey || "not-needed",
      baseURL: apiUrl,
      dangerouslyAllowBrowser: true,
    })
    this.modelName = modelName
  }

  async getModel(modelName?: string) {
    return new OpenAIChatCompletionsModel(this.client, modelName || this.modelName)
  }

  async listModels(): Promise<Array<{ id: string }>> {
    try {
      const response = await this.client.models.list()
      return response.data
    } catch (error) {
      console.error("Error listing models:", error)
      return []
    }
  }
}

const AI_CONFIG = {
  apiUrl: "https://yalr.v0l.io/v1",
  model: "code",
  apiKey: "sk_fU9Xul8T5VkYUBQz8pElyms7",
}

export interface ModelInfo {
  id: string
  name: string
}

export type AiStreamEvent =
  | { type: "done" }
  | { type: "error"; error: Error | string }
  | { type: "text"; content: string }
  | { type: "thinking"; content: string }
  | { type: "tool_call"; name: string; args: object | undefined }
  | { type: "tool_result"; name: string; result: object | string | undefined }

export interface ChatHistoryItem {
  role: "user" | "assistant"
  content: string
}

interface AgentInstance {
  provider: CustomModelProvider
  agent: Agent
  runner: Runner
  session: Session
}

export function useAiAgent() {
  const agentRef = useRef<AgentInstance | null>(null)
  const { publisher, system } = useEventPublisher()
  const search = useMentionSearch()
  const agentConfig = usePreferences(s => ({
    url: s.agentUrl,
    key: s.agentKey,
    model: s.agentModel,
  }))
  const memoryRef = useRef(new MemorySession())

  useEffect(() => {
    // reset agent on config change
    agentRef.current = null
  }, [agentConfig, agentRef])

  const getOrCreate = useCallback(() => {
    if (agentRef.current) return agentRef.current

    setTracingDisabled(true)

    const apiUrl = agentConfig.url || AI_CONFIG.apiUrl
    const apiKey = agentConfig.key || AI_CONFIG.apiKey
    const modelName = agentConfig.model || AI_CONFIG.model
    const modelProvider = new CustomModelProvider(apiUrl, apiKey, modelName)
    const runner = new Runner({ modelProvider })

    const tools = [
      tool({
        name: "create_event",
        description: "Create a new Nostr event",
        parameters: z
          .object({
            content: z.string().describe("The content of the event"),
            kind: z.number().describe("The event kind number"),
            tags: z
              .array(z.array(z.string()))
              .optional()
              .describe("Nostr tags, for referencing other events / users, optional"),
            created_at: z.number().optional().describe("Created timestamp as unix seconds, optional"),
          })
          .describe("Unsigned nostr event"),
        execute: async input => {
          try {
            const es = await publisher?.generic(eb => {
              for (const [k, v] of Object.entries(input)) {
                switch (k) {
                  case "created_at": {
                    if (typeof v === "number") {
                      eb.createdAt(v)
                      break
                    } else {
                      throw "Created at must be a number"
                    }
                  }
                  case "kind": {
                    if (typeof v === "number") {
                      eb.kind(v)
                      break
                    } else {
                      throw "Kind must be a number"
                    }
                  }
                  case "content": {
                    if (typeof v === "string") {
                      eb.content(v)
                      break
                    } else {
                      throw "Content must be a string"
                    }
                  }
                  case "tags": {
                    if (Array.isArray(v)) {
                      if (v.length === 0) break
                      if ((v as Array<never>).every(b => Array.isArray(b))) {
                        for (const t of v as Array<Array<string>>) {
                          eb.tag(t)
                        }
                      }
                    } else {
                      throw "Tags must be 2d array of strings, each entry must have at least 2 items (k,v)"
                    }
                  }
                }
              }
              return eb
            })
            return JSON.stringify(es)
          } catch (error) {
            return `Error creating post: ${error instanceof Error ? error.message : String(error)}`
          }
        },
      }),
      tool({
        name: "search_username",
        description:
          "Search for users by name or NIP-05 using fuzzy matching. Returns matching profiles with their pubkeys, display names, and NIP-05 addresses. Use this when you need to find a user's profile before following them or mentioning them.",
        parameters: z.object({
          query: z.string().describe("Search query - user name, display name, or NIP-05 address"),
        }),
        execute: async input => {
          try {
            const results = await search(input.query)
            if (!results || results.length === 0) {
              return "No users found"
            }
            const formatted = results.slice(0, 10).map(p => ({
              name: p.display_name || p.name || "Unknown",
              nip05: p.nip05 || "no nip05",
              pubkey: p.pubkey,
              npub: hexToBech32("npub", p.pubkey),
            }))
            return JSON.stringify(formatted)
          } catch (error) {
            return `Error searching users: ${error instanceof Error ? error.message : String(error)}`
          }
        },
      }),
      tool({
        name: "update_profile",
        description: "Update user profile information",
        parameters: z.object({
          displayName: z.string().nullish().describe("Display name"),
          bio: z.string().nullish().describe("Bio/note"),
          avatarUrl: z.string().nullish().describe("Profile image URL"),
          bannerUrl: z.string().nullish().describe("Banner image URL"),
          website: z.string().nullish().describe("Website URL"),
        }),
        execute: async input => {
          if (!publisher) return JSON.stringify({ error: "Not logged in, cannot update profile" })
          try {
            const current = await system.config.profiles.get(publisher.pubKey)
            const { loaded, created, pubkey, npub, deleted, zapService, isNostrAddressValid, ...existing } = (current ??
              {}) as Record<string, unknown>
            const profile = existing as UserMetadata
            if (input.displayName) profile.display_name = input.displayName
            if (input.bio) profile.about = input.bio
            if (input.avatarUrl) profile.picture = input.avatarUrl
            if (input.bannerUrl) profile.banner = input.bannerUrl
            if (input.website) profile.website = input.website
            const event = await publisher.metadata(profile)
            return JSON.stringify(event)
          } catch (error) {
            return `Error updating profile: ${error instanceof Error ? error.message : String(error)}`
          }
        },
      }),
      tool({
        name: "query_nostr",
        description:
          "Query the local relay for Nostr events using REQ filters. IMPORTANT: authors must be 64-char hex pubkeys, NOT npub/nip05. Use 'search_username' for names. For fetching a specific event by nevent/naddr link, use 'prepare_event_filter' first to get the correct filter with relay hints.",
        parameters: z.object({
          filters: z
            .array(NostrFilterSchema)
            .describe(
              "Array of Nostr REQ filter objects. Each filter can have: authors (64-char hex only), kinds, ids, #e, #p, #t, #a, search, since, until, and relays (array of URLs). IMPORTANT: If you have a nevent/naddr link, first call 'prepare_event_filter' to get a properly formatted filter with relay hints.",
            ),
        }),
        execute: async input => {
          try {
            if (!input.filters || !Array.isArray(input.filters) || input.filters.length === 0) {
              return "Error: filters must be a non-empty array of filter objects"
            }

            const req = new RequestBuilder(`ai-query-${Date.now()}`)

            // Build filters - relays should be inside the filter object, not as a separate parameter
            for (const f of input.filters) {
              req.withBareFilter(
                Object.fromEntries(Object.entries(f).filter(([, v]) => v !== null && v !== undefined)) as ReqFilter,
              )
            }

            const events = await system.Fetch(req)
            const count = events ? events.length : 0

            if (count === 0) {
              return JSON.stringify({
                type: "query",
                filters: input.filters,
                count: 0,
                note: "No events found matching your query (either no events exist or relays timed out)",
              })
            }
            return JSON.stringify(events)
          } catch (error) {
            return `Error querying Nostr: ${error instanceof Error ? error.message : String(error)}`
          }
        },
      }),
      tool({
        name: "prepare_event_filter",
        description:
          "Take a nevent or naddr link and return the properly formatted filter object with relay hints. Use this before calling 'query_nostr' when you have a specific event link. Returns a filter object ready to be passed to query_nostr.",
        parameters: z.object({
          link: z.string().describe("nevent or naddr link (e.g., 'nevent1...' or 'naddr1...')"),
        }),
        execute: async input => {
          try {
            const link = tryParseNostrLink(input.link)
            if (!link) {
              return `Failed to parse link: ${input.link}`
            }

            const filter: Record<string, any> = {}

            if (link.type === "nevent" || link.type === "note") {
              filter.ids = [link.id]
            } else if (link.type === "naddr") {
              filter["#a"] = [`${link.kind}:${link.author}:${link.id}`]
            } else {
              return `Unsupported link type: ${link.type}`
            }

            // Add relay hint if available (included in filter object)
            if (link.relays && link.relays.length > 0) {
              filter.relays = link.relays
            }

            // Add author hint if available
            if (link.author) {
              if (link.type === "nevent" || link.type === "naddr") {
                filter.authors = [link.author]
              }
            }

            // Add kind hint if available
            if (link.kind) {
              filter.kinds = [link.kind]
            }

            return JSON.stringify({
              filter,
              note: "Pass the 'filter' object above directly to query_nostr's filters parameter",
            })
          } catch (error) {
            return `Error preparing filter: ${error instanceof Error ? error.message : String(error)}`
          }
        },
      }),
      tool({
        name: "update_preferences",
        description: "Update application preferences",
        parameters: z.object({
          theme: z.enum(["light", "dark", "auto"]).nullable().describe("Theme preference"),
          language: z.string().nullable().describe("Language preference"),
          notificationsEnabled: z.boolean().nullable().describe("Enable/disable notifications"),
          showNsfw: z.boolean().nullable().describe("Show NSFW content"),
        }),
        execute: async () => JSON.stringify({ type: "preferences", note: "not yet implemented" }),
      }),
      tool({
        name: "decode_nostr_link",
        description:
          "Decode a Nostr link string (npub, nprofile, nevent, naddr, note, nsec) into its component parts. Returns the type, id, kind (if applicable), author, relays, and scope.",
        parameters: z.object({
          linkString: z
            .string()
            .describe("Nostr link string to decode (e.g., 'npub1...', 'nprofile1...', 'nevent1...', 'naddr1...')"),
        }),
        execute: async input => {
          try {
            const link = tryParseNostrLink(input.linkString)
            if (!link) {
              return `Failed to parse NostrLink: ${input.linkString}`
            }
            return JSON.stringify({
              type: link.type,
              id: link.id,
              kind: link.kind,
              author: link.author,
              relays: link.relays,
              scope: link.scope,
            })
          } catch (error) {
            return `Error decoding NostrLink: ${error instanceof Error ? error.message : String(error)}`
          }
        },
      }),
      tool({
        name: "encode_nostr_link",
        description:
          "Encode a Nostr link into its bech32 representation (npub, nprofile, nevent, naddr, note, nsec). Requires linkType and linkId at minimum.",
        parameters: z.object({
          linkType: z.enum(["npub", "nprofile", "nevent", "naddr", "note", "nsec"]).describe("Type of link to encode"),
          linkId: z.string().describe("ID (hex for events/profiles, string for others)"),
          linkKind: z.number().optional().describe("Kind number (required for naddr)"),
          linkAuthor: z.string().optional().describe("Author pubkey hex (for nprofile/nevent/naddr)"),
          linkRelays: z.array(z.string()).optional().describe("Relay URLs (optional)"),
        }),
        execute: async input => {
          try {
            // Map linkType to NostrPrefix
            let prefix: NostrPrefix
            switch (input.linkType) {
              case "npub":
                prefix = NostrPrefix.PublicKey
                break
              case "nprofile":
                prefix = NostrPrefix.Profile
                break
              case "nevent":
                prefix = NostrPrefix.Event
                break
              case "naddr":
                prefix = NostrPrefix.Address
                break
              case "note":
                prefix = NostrPrefix.Note
                break
              case "nsec":
                prefix = NostrPrefix.PrivateKey
                break
              default:
                return `Invalid linkType: ${input.linkType}`
            }
            const link = new NostrLink(prefix, input.linkId, input.linkKind, input.linkAuthor, input.linkRelays)
            return JSON.stringify({ encoded: link.encode() })
          } catch (error) {
            return `Error encoding NostrLink: ${error instanceof Error ? error.message : String(error)}`
          }
        },
      }),
    ]

    let systemPrompt = SnortSystemPrompt
    if (publisher?.pubKey) {
      systemPrompt += `\nThe currently logged in user pubkey is ${publisher.pubKey}`
    }
    const agent = new Agent({
      name: "Snort AI Assistant",
      instructions: systemPrompt,
      tools,
    })
    const newAgent = {
      provider: modelProvider,
      agent,
      runner,
      session: memoryRef.current,
    }
    agentRef.current = newAgent

    return newAgent
  }, [publisher, system, agentConfig, memoryRef])

  const runStream = useCallback(
    async function* (message: string): AsyncGenerator<AiStreamEvent> {
      const { agent, runner, session } = getOrCreate()

      const stream = await runner.run(agent, message, { stream: true, session: session } as const)

      for await (const event of stream) {
        if (event.type === "raw_model_stream_event") {
          const data = (event as unknown as { data: Record<string, unknown> }).data
          if (!data) continue

          if (data.type === "output_text_delta" && typeof data.delta === "string") {
            yield { type: "text", content: data.delta }
          } else if (data.type === "model") {
            const chunk = data.event as {
              choices?: Array<{ delta?: { content?: string; reasoning?: string; reasoning_content?: string } }>
            }
            const delta = chunk?.choices?.[0]?.delta
            const reasoning = delta?.reasoning || delta?.reasoning_content
            if (reasoning) {
              yield { type: "thinking", content: reasoning }
            }
          }
        } else if (event instanceof RunItemStreamEvent) {
          console.debug("RAW AGENT MSG:", event)
          switch (event.name) {
            case "tool_called": {
              const toolCall = event.item as RunToolCallItem
              if ("name" in toolCall.rawItem && "arguments" in toolCall.rawItem) {
                let args = {}
                try {
                  args = JSON.parse(toolCall.rawItem.arguments as string)
                } catch {}
                yield { type: "tool_call", name: toolCall.rawItem.name, args }
              }
              break
            }
            case "tool_output": {
              const toolOutput = event.item as RunToolCallOutputItem
              let result: object | string | undefined
              if (toolOutput.output) {
                if (typeof toolOutput.output === "string") {
                  try {
                    result = JSON.parse(toolOutput.output)
                  } catch {
                    result = toolOutput.output
                  }
                } else {
                  result = toolOutput.output
                }
              }
              yield {
                type: "tool_result",
                name: "name" in event.item.rawItem ? (event.item.rawItem.name as string) : event.item.rawItem.id!,
                result: result,
              }
              break
            }
            default: {
              console.warn("Unhandeled event item", event)
            }
          }
        }
      }
      yield {
        type: "done",
      }
    },
    [getOrCreate],
  )

  return {
    runStream,
    models: useCallback(async () => {
      const { provider } = getOrCreate()
      return await provider.listModels()
    }, [getOrCreate]),
  }
}
