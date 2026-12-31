import { SafeSync } from "./safe-sync"
import {
  decryptSigner,
  EventBuilder,
  type EventSigner,
  type NostrEvent,
  type NostrLink,
  type SystemInterface,
} from ".."
import debug from "debug"
import EventEmitter from "eventemitter3"

interface JsonEventSyncEvents {
  change(): void
}

export class JsonEventSync<T> extends EventEmitter<JsonEventSyncEvents> {
  #log = debug("JsonEventSync")
  #sync: SafeSync
  #json: T
  #loadedId?: string
  #savedJson: string
  #synced = false

  constructor(
    initValue: T,
    readonly link: NostrLink,
    readonly encrypt: boolean,
  ) {
    super()
    this.#sync = new SafeSync(link)
    this.#json = initValue
    this.#savedJson = JSON.stringify(initValue)
  }

  get json(): T {
    return { ...this.#json }
  }

  get synced() {
    return this.#synced
  }

  get #loaded() {
    return this.#sync.didSync && this.#sync.value?.id === this.#loadedId
  }

  /**
   * Check if there are pending changes (local value differs from synced value)
   */
  get hasPendingChanges(): boolean {
    return this.#loaded && this.#savedJson !== JSON.stringify(this.#json)
  }

  /**
   * Update the local JSON value without saving to Nostr
   * Call persist() separately to save changes
   */
  setJson(val: T) {
    this.#json = val
    this.emit("change")
  }

  async sync(signer: EventSigner | undefined, system: SystemInterface, relays?: Array<string>) {
    this.#synced = false
    this.emit("change")
    try {
      return await this.#load(signer, system, relays)
    } finally {
      this.#synced = true
      this.emit("change")
    }
  }

  async #load(signer: EventSigner | undefined, system: SystemInterface, relays?: Array<string>) {
    const res = await this.#sync.sync(system, relays)
    this.#log("Sync result %O", res)
    const value = this.#sync.value
    if (value && value.id !== this.#loadedId) {
      if (this.encrypt) {
        if (!signer) return
        this.#json = JSON.parse(await decryptSigner(value.content, signer)) as T
      } else {
        this.#json = JSON.parse(value.content) as T
      }
      this.#loadedId = value.id
      this.#savedJson = JSON.stringify(this.#json)
    }

    return res
  }

  /**
   * Persist the current local JSON state to Nostr
   */
  async persist(signer: EventSigner, system: SystemInterface) {
    this.#log("Persisting: %O", this.#json)
    if (!this.#loaded) {
      throw new Error("Cannot save, the saved value has not been loaded")
    }
    let next = this.#sync.value ? ({ ...this.#sync.value } as NostrEvent) : undefined
    let isNew = false
    if (!next) {
      const eb = new EventBuilder()
      eb.fromLink(this.link)
      next = eb.build()
      isNew = true
    }

    const json = JSON.stringify(this.#json)
    next.content = this.encrypt ? await signer.nip44Encrypt(json, await signer.getPubKey()) : json

    await this.#sync.update(next, signer, system, !isNew)
    this.#loadedId = this.#sync.value?.id
    this.#savedJson = json
    this.emit("change")
  }

  /**
   * Update the json content and immediately save to Nostr
   * @deprecated Use setJson() + persist() for better control
   */
  async updateJson(val: T, signer: EventSigner, system: SystemInterface) {
    this.setJson(val)
    await this.persist(signer, system)
  }
}
