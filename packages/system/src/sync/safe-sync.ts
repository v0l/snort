import {
  EventExt,
  type EventSigner,
  EventType,
  type NostrEvent,
  type NostrLink,
  type NotSignedNostrEvent,
  RequestBuilder,
  type SystemInterface,
} from ".."
import { unixNow } from "@snort/shared"

import { SafeSyncGracePeriod, SafeSyncPickN } from "../const"
import debug from "debug"

/**
 * Safely sync replacable events to nostr
 *
 * Usefule for the following critical kinds:
 * 0 (Metadata)
 * 3 (Contacts)
 * 10002 (Relays)
 * 30078 (AppData)
 */
export class SafeSync {
  #log = debug("SafeSync")
  #base: NostrEvent | undefined
  #didSync = false

  constructor(readonly link: NostrLink) {}

  /**
   * Return a copy of the internal value
   */
  get value() {
    return this.#base ? { ...this.#base } : undefined
  }

  get didSync() {
    return this.#didSync
  }

  /**
   * Fetch the latest version
   */
  async sync(system: SystemInterface, relays?: Array<string>) {
    if (this.link.kind === undefined || this.link.author === undefined) {
      throw new Error("Kind must be set")
    }

    return await this.#sync(system, relays)
  }

  /**
   * Set the base value
   * @param ev
   */
  setBase(ev: NostrEvent) {
    this.#checkForUpdate(ev, false)
    this.#base = ev
  }

  /**
   * Publish an update for this event
   *
   * Event will be signed again inside
   * @param ev
   */
  async update(
    next: NostrEvent | NotSignedNostrEvent,
    signer: EventSigner,
    system: SystemInterface,
    mustExist?: boolean,
  ) {
    if (!this.#didSync) {
      throw new Error("Cannot update, please call sync() first")
    }
    if ("sig" in next) {
      next.id = ""
      next.sig = ""
    }
    const signed = await this.#signEvent(next, signer)
    this.#checkForUpdate(signed, mustExist ?? true)

    await system.BroadcastEvent(signed)
    this.#base = signed
  }

  async #signEvent(next: NotSignedNostrEvent, signer: EventSigner) {
    const toSign = { ...next, id: "", sig: "" } as NostrEvent
    toSign.created_at = Math.max(unixNow(), (this.#base?.created_at ?? 0) + 1)
    toSign.id = EventExt.createId(toSign)
    return await signer.sign(toSign)
  }

  async #sync(system: SystemInterface, relays?: Array<string>) {
    const rb = new RequestBuilder(this.#didSync ? `sync:${crypto.randomUUID()}` : "sync")
    rb.withOptions({ skipCache: true, gracePeriod: SafeSyncGracePeriod, outboxPickN: SafeSyncPickN })
    const f = rb.withFilter().link(this.link)
    if (this.#base) {
      f.since(this.#base.created_at)
    }
    if (relays && relays.length > 0) {
      rb.withFilter().link(this.link).relay(relays)
    }
    const results = await system.Fetch(rb)
    const res = results.find(a => this.link.matchesEvent(a))
    this.#log("Got result %O", res)
    const isUpdate = res !== undefined && res.created_at > (this.#base?.created_at ?? 0)
    if (isUpdate) {
      this.#base = res
    }
    this.#didSync = true
    return isUpdate
  }

  #checkForUpdate(ev: NostrEvent, mustExist: boolean) {
    if (!this.#base) {
      if (mustExist) {
        throw new Error("No previous version detected")
      } else {
        return
      }
    }
    const prevTag = ev.tags.find(a => a[0] === "previous")
    if (prevTag && prevTag[1] !== this.#base.id) {
      throw new Error("Previous tag does not match our version")
    }
    if (EventExt.getType(ev.kind) !== EventType.Replaceable && EventExt.getType(ev.kind) !== EventType.Addressable) {
      throw new Error("Not a replacable event kind")
    }
    if (this.#base.created_at >= ev.created_at) {
      throw new Error("Same version, cannot update")
    }
  }
}
