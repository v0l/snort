import type { RelaySettings } from "@snort/system"
import { FormattedMessage } from "react-intl"

import useLogin from "@/Hooks/useLogin"

export default function RelayPermissions({ addr, settings }: { addr: string; settings: RelaySettings }) {
  const { state } = useLogin(s => ({ v: s.state.version, state: s.state }))

  return (
    <div className="flex gap-2 cursor-pointer select-none">
      <div
        className={settings.read ? "" : "text-gray"}
        onClick={() =>
          state.updateRelay(addr, {
            read: !settings.read,
            write: settings.write,
          })
        }
      >
        <FormattedMessage defaultMessage="Read" />
      </div>
      <div
        className={settings.write ? "" : "text-gray"}
        onClick={() =>
          state.updateRelay(addr, {
            read: settings.read,
            write: !settings.write,
          })
        }
      >
        <FormattedMessage defaultMessage="Write" />
      </div>
    </div>
  )
}
