import { ExternalStore, unixNow } from "@snort/shared"
import { type ReactNode, useSyncExternalStore } from "react"
import { createPortal } from "react-dom"
import { v4 as uuid } from "uuid"

import Icon from "@/Components/Icons/Icon"
import { useHydrated } from "@/Hooks/useHydrated"

interface ToastNotification {
  element: ReactNode | ((remove: () => void) => ReactNode)
  expire?: number
  icon?: string
  id?: string
}

class ToasterSlots extends ExternalStore<Array<ToastNotification>> {
  #stack: Array<ToastNotification> = []

  push(n: ToastNotification) {
    n.expire ??= unixNow() + 10
    n.id ??= uuid()
    this.#stack.push(n)
    this.notifyChange()
  }

  takeSnapshot(): ToastNotification[] {
    return [...this.#stack]
  }

  remove(id?: string) {
    this.#stack = this.#stack.filter(a => a.id !== id)
    this.notifyChange()
  }
}

export const Toastore = new ToasterSlots()

export async function saveOrToast(save: () => Promise<void>, message: (reason: string) => ReactNode) {
  try {
    await save()
  } catch (e) {
    console.error(e)
    Toastore.push({ element: message(e instanceof Error ? e.message : String(e)) })
  }
}

export default function Toaster() {
  const toast = useSyncExternalStore(
    c => Toastore.hook(c),
    () => Toastore.snapshot(),
    () => Toastore.snapshot(),
  )
  const hydrated = useHydrated()
  if (!hydrated) return null

  return createPortal(
    <div className="fixed bottom-20 md:bottom-0.5 left-0.5 right-0.5 md:right-auto flex flex-col-reverse items-start z-[9999] gap-1">
      {toast.map(a => (
        <div className="px-3 py-2 rounded-lg border bg-layer-1 gap-2 fade-in" key={a.id}>
          {a.icon && <Icon name={a.icon} />}
          {typeof a.element === "function" ? a.element(() => Toastore.remove(a.id)) : a.element}
        </div>
      ))}
    </div>,
    document.body,
  )
}
