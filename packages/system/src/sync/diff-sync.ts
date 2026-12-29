import debug from "debug"
import { EventEmitter } from "eventemitter3"
import {
  decryptSigner,
  EventBuilder,
  type EventSigner,
  type NostrLink,
  type NotSignedNostrEvent,
  type SystemInterface,
} from ".."
import { SafeSync } from "./safe-sync"

interface TagDiff {
  type: "add" | "remove" | "replace" | "update"
  tag: Array<string> | Array<Array<string>>
}

interface DiffSyncTagsEvents {
  change(): void
}

function parseTags(plain: string | undefined): Array<Array<string>> | undefined {
  if (plain === undefined) return
  if (plain === "") return []
  try {
    const tags: unknown = JSON.parse(plain)
    if (Array.isArray(tags) && tags.every(a => Array.isArray(a))) return tags
  } catch {
    return
  }
}

/**
 * Add/Remove tags from event
 */
export class DiffSyncTags extends EventEmitter<DiffSyncTagsEvents> {
  #log = debug("DiffSyncTags")
  #sync: SafeSync
  #changes: Array<TagDiff> = []
  #changesEncrypted: Array<TagDiff> = []
  #decrypted?: { content: string; plain: string }

  constructor(
    readonly link: NostrLink,
    readonly contentEncrypted: boolean,
    readonly fallbackTags?: () => Array<Array<string>>,
  ) {
    super()
    this.#sync = new SafeSync(link)
  }

  /**
   * Get the raw storage event
   */
  get value() {
    return this.#sync.value
  }

  /**
   * Get the current tag set
   */
  get tags() {
    const base = this.#sync.value?.tags ?? (this.hasChanges ? this.fallbackTags?.() : undefined)
    return this.#applyChanges(base ?? [], this.#changes)
  }

  /**
   * Get decrypted content
   */
  get encryptedTags() {
    return parseTags(this.#decrypted?.plain) ?? []
  }

  get hasChanges() {
    return this.#changes.length > 0 || this.#changesEncrypted.length > 0
  }

  get hasPendingChanges() {
    if (!this.hasChanges) return false
    const differs = (from: Array<Array<string>>, to: Array<Array<string>>) =>
      JSON.stringify(this.#applyChanges(from, [])) !== JSON.stringify(to)
    const encrypted = this.encryptedTags
    return (
      differs(this.#sync.value?.tags ?? [], this.tags) ||
      differs(encrypted, this.#applyChanges(encrypted, this.#changesEncrypted))
    )
  }

  /**
   * Add a tag
   */
  add(tag: Array<string> | Array<Array<string>>, encrypted = false) {
    ;(encrypted ? this.#changesEncrypted : this.#changes).push({
      type: "add",
      tag,
    })
    this.emit("change")
  }

  /**
   * Remove a tag
   */
  remove(tag: Array<string> | Array<Array<string>>, encrypted = false) {
    ;(encrypted ? this.#changesEncrypted : this.#changes).push({
      type: "remove",
      tag,
    })
    this.emit("change")
  }

  /**
   * Update a tag (remove+add)
   */
  update(tag: Array<string> | Array<Array<string>>, encrypted = false) {
    ;(encrypted ? this.#changesEncrypted : this.#changes).push({
      type: "update",
      tag,
    })
    this.emit("change")
  }

  /**
   * Replace all the tags
   */
  replace(tag: Array<Array<string>>, encrypted = false) {
    ;(encrypted ? this.#changesEncrypted : this.#changes).push({
      type: "replace",
      tag,
    })
    this.emit("change")
  }

  async sync(signer: EventSigner | undefined, system: SystemInterface) {
    const isSync = await this.#sync.sync(system)
    await this.#afterSync(signer)
    if (isSync) this.emit("change")
  }

  /**
   * Apply changes and save
   */
  async persist(signer: EventSigner, system: SystemInterface, content?: string) {
    if (content === undefined && !this.hasChanges) return

    if (!this.#sync.value) {
      await this.#sync.sync(system)
      await this.#afterSync(signer)
    }

    const isNew = this.#sync.value === undefined
    const hasPrivateChanges = this.#changesEncrypted.length > 0
    if (hasPrivateChanges) {
      await this.#requireReadable(signer)
    }
    const next = this.#nextEvent(content)
    let nextDecrypted = content === undefined ? this.#decrypted : undefined
    if (hasPrivateChanges) {
      const plain = next.content
      next.content = await signer.nip44Encrypt(plain, await signer.getPubKey())
      nextDecrypted = { content: next.content, plain }
    }
    await this.#sync.update(next, signer, system, !isNew)

    // update decrypted content after internal sync update
    this.#decrypted = nextDecrypted
    this.emit("change")
  }

  async #afterSync(signer: EventSigner | undefined) {
    if (this.#sync.value?.content && this.contentEncrypted && signer) {
      await this.#decrypt(this.#sync.value.content, signer)
      this.emit("change")
    }
  }

  async #decrypt(content: string, signer: EventSigner) {
    if (this.#decrypted?.content !== content) {
      this.#decrypted = { content, plain: await decryptSigner(content, signer) }
    }
  }

  async #requireReadable(signer: EventSigner) {
    const content = this.#sync.value?.content
    if (!content) return
    await this.#decrypt(content, signer)
    if (!parseTags(this.#decrypted?.plain)) {
      throw new Error("The private entries of this list could not be read, nothing was saved")
    }
  }

  #nextEvent(content?: string): NotSignedNostrEvent {
    if (content !== undefined && this.#changesEncrypted.length > 0) {
      throw new Error("Cannot have both encrypted tags and explicit content")
    }
    let isNew = false
    let next = this.#sync.value ? { ...this.#sync.value } : undefined
    if (!next) {
      const eb = new EventBuilder()
      eb.fromLink(this.link)
      next = eb.build()
      isNew = true
    }

    if (isNew) {
      next.tags.push(...(this.fallbackTags?.() ?? []))
    }

    // apply changes onto next
    next.tags = this.#applyChanges(next.tags, this.#changes)
    if (this.#changesEncrypted.length > 0 && !content) {
      const encryptedTags = this.#applyChanges(isNew ? [] : this.encryptedTags, this.#changesEncrypted)
      next.content = JSON.stringify(encryptedTags)
    } else if (content) {
      next.content = content
    }

    this.#log("Built next event %O", next)
    return next
  }

  #applyChanges(source: Array<Array<string>>, changes: Array<TagDiff>) {
    const tags = [...source]
    for (const change of changes) {
      if (change.tag.length === 0 && change.type !== "replace") continue

      switch (change.type) {
        case "add": {
          const changeTags = Array.isArray(change.tag[0])
            ? (change.tag as Array<Array<string>>)
            : [change.tag as Array<string>]
          for (const changeTag of changeTags) {
            const existing = tags.findIndex(a => changeTag[0] === a[0] && changeTag[1] === a[1])
            if (existing === -1) {
              tags.push(changeTag)
            } else {
              this.#log("Tag already exists: %O", changeTag)
            }
          }
          break
        }
        case "remove": {
          const changeTags = Array.isArray(change.tag[0])
            ? (change.tag as Array<Array<string>>)
            : [change.tag as Array<string>]
          for (const changeTag of changeTags) {
            const existing = tags.findIndex(a => changeTag[0] === a[0] && changeTag[1] === a[1])
            if (existing !== -1) {
              tags.splice(existing, 1)
            } else {
              this.#log("Could not find tag to remove: %O", changeTag)
            }
          }
          break
        }
        case "update": {
          const changeTags = Array.isArray(change.tag[0])
            ? (change.tag as Array<Array<string>>)
            : [change.tag as Array<string>]
          for (const changeTag of changeTags) {
            const existing = tags.findIndex(a => changeTag[0] === a[0] && changeTag[1] === a[1])
            if (existing !== -1) {
              tags[existing] = changeTag
            } else {
              this.#log("Could not find tag to update: %O", changeTag)
            }
          }
          break
        }
        case "replace": {
          tags.splice(0, tags.length)
          tags.push(...(change.tag as Array<Array<string>>))
          break
        }
      }
    }

    // remove duplicates
    return tags.filter((v, i, arr) => {
      let hasAnother = false
      for (let x = i + 1; x < arr.length; x++) {
        if (arr[x][0] === v[0] && arr[x][1] === v[1]) {
          hasAnother = true
          break
        }
      }
      return !hasAnother
    })
  }
}
