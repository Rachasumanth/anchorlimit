import { useCallback, useEffect, useRef, useState } from 'react'
import { getQuote, getReferences, type Quote, type Reference } from './api'

export function useReferences() {
  const [refs, setRefs] = useState<Record<string, Reference> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    try {
      setRefs(await getReferences())
      setError(null)
    } catch (e: any) {
      setError(e.message)
    }
  }, [])
  useEffect(() => {
    load()
    const t = setInterval(load, 30_000)
    return () => clearInterval(t)
  }, [load])
  return { refs, error, reload: load }
}

export type QuoteState = { quote?: Quote; error?: string }

/** Fetches quotes for several mints with limited concurrency (Jupiter's key is rate limited). */
export function useQuotes(mints: string[], usd: number) {
  const [quotes, setQuotes] = useState<Record<string, QuoteState>>({})
  const gen = useRef(0)
  const key = mints.join(',')
  const load = useCallback(async () => {
    const g = ++gen.current
    const queue = key.split(',').filter(Boolean)
    const worker = async () => {
      for (let m = queue.shift(); m; m = queue.shift()) {
        let st: QuoteState
        try {
          st = { quote: await getQuote(m, usd) }
        } catch (e: any) {
          st = { error: e.message }
        }
        if (g !== gen.current) return
        setQuotes((q) => ({ ...q, [m]: st.quote ? st : { quote: q[m]?.quote, error: st.error } }))
      }
    }
    await Promise.all([worker(), worker(), worker()])
  }, [key, usd])
  useEffect(() => {
    if (!(usd >= 1)) return
    const t0 = setTimeout(load, 300)
    const t = setInterval(load, 30_000)
    return () => {
      clearTimeout(t0)
      clearInterval(t)
      gen.current++
    }
  }, [load, usd])
  return { quotes, reload: load }
}
