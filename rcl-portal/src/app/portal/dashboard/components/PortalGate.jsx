'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Lock } from 'lucide-react'
import { formatColombo, useEventInfo } from '@/hooks/useEventInfo'
import { gateFor, isPageOpen } from '@/lib/portalGates.mjs'

/** Blocks a gated page that is opened by its address before its date. */
export default function PortalGate({ children }) {
  const pathname = usePathname()
  const info = useEventInfo()
  const gate = gateFor(pathname)

  if (!gate) return children
  if (info === null) return <p className="py-20 text-center text-sm text-white/60">Loading…</p>
  if (isPageOpen(pathname, info)) return children

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center text-center text-white">
      <Lock className="mb-4 h-12 w-12 text-white/50" />
      <h1 className="text-2xl font-bold">Not open yet</h1>
      <p className="mt-2 text-sm text-white/70">
        This page opens {gate.when}{info[gate.date] ? ` (${formatColombo(info[gate.date])})` : ''}.
      </p>
      <Link href="/portal/dashboard" className="mt-6 rounded-md bg-cranberry px-5 py-2 text-sm font-semibold text-white">Back to overview</Link>
    </div>
  )
}
