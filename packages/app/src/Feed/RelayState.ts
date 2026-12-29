import { sanitizeRelayUrl } from "@snort/shared"
import { SnortContext } from "@snort/system-react"
import { use, useEffect, useReducer } from "react"

export default function useRelayState(addr: string) {
  const system = use(SnortContext)
  const [, refresh] = useReducer((n: number) => n + 1, 0)

  useEffect(() => {
    const url = sanitizeRelayUrl(addr)
    const update = () => {
      refresh()
      system.pool.getConnection(addr)?.infoReady?.then(refresh)
    }
    const onChange = (address: string) => {
      if (address === url) update()
    }
    system.pool.on("connected", onChange)
    system.pool.on("disconnect", onChange)
    system.pool.on("connectFailed", onChange)
    update()
    return () => {
      system.pool.off("connected", onChange)
      system.pool.off("disconnect", onChange)
      system.pool.off("connectFailed", onChange)
    }
  }, [addr, system])

  return system.pool.getConnection(addr)
}
