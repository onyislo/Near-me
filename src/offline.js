import { useEffect, useSyncExternalStore } from 'react'
import { get, update } from 'idb-keyval'
import { backendUrl, db, loadRecords, rememberedAccountId, result } from './data'

const copyKey = `near-me-offline-v1:${backendUrl}`
const listeners = new Set()
const copies = new Map()
const reads = new Map()
const syncing = new Map()
const keyFor = (accountId) => `${copyKey}:${accountId}`
const channel = db && typeof BroadcastChannel === 'function' ? new BroadcastChannel(copyKey) : null

async function reloadCopy(accountId) {
  const version = (reads.get(accountId) ?? 0) + 1
  reads.set(accountId, version)
  let stored = null
  try { stored = await get(keyFor(accountId)) ?? null } catch {}
  if (version !== reads.get(accountId)) return
  copies.set(accountId, stored)
  for (const listener of listeners) listener()
}

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

channel?.addEventListener('message', (event) => {
  if (reads.has(event.data)) reloadCopy(event.data)
})

export function useOfflineCopy(accountId) {
  const copy = useSyncExternalStore(subscribe, () => accountId ? copies.get(accountId) : null)
  useEffect(() => {
    if (accountId) reloadCopy(accountId)
  }, [accountId])
  return copy
}

async function updateCopy(accountId, change) {
  let changed = false
  await update(keyFor(accountId), (previous) => {
    const next = change(previous)
    changed = previous !== next
    return next
  })
  if (!changed) return
  await reloadCopy(accountId)
  channel?.postMessage(accountId)
}

export async function saveOfflineCopy(user, { records, syncedAt }, enable = false) {
  if (rememberedAccountId() !== user.id) throw new Error('Sign in and allow this device to keep your session before enabling offline editing.')
  await updateCopy(user.id, (previous) => {
    if (previous ? previous.changes.length || previous.syncedAt >= syncedAt : !enable) return previous
    return { user: { id: user.id, email: user.email }, records, syncedAt, changes: [], resolved: {}, blocked: null }
  })
}

export function clearOfflineCopy(accountId) {
  return updateCopy(accountId, (previous) => previous?.changes.length ? previous : null)
}

export async function queueOfflineEdit(accountId, operation, payload, expected) {
  if (rememberedAccountId() !== accountId) throw new Error('Sign in again to save changes on this device.')
  const edit = { id: crypto.randomUUID(), operation, payload: expected ? { ...payload, expected } : payload, occurredAt: new Date().toISOString() }
  await updateCopy(accountId, (previous) => {
    if (!previous) throw new Error('Enable Keep an offline copy before editing offline.')
    return { ...previous, changes: [...previous.changes, edit] }
  })
  return { queued: true }
}

export function resolveSyncBlock(accountId, id, discard = false) {
  return updateCopy(accountId, (previous) => {
    if (previous?.blocked?.id !== id || (discard && !previous.blocked.rejected)) return previous
    return { ...previous, blocked: null, changes: discard ? previous.changes.filter((edit) => edit.id !== id) : previous.changes }
  })
}

async function drainEdits(accountId) {
  if (!navigator.onLine || rememberedAccountId() !== accountId) return
  const saved = await get(keyFor(accountId))
  if (!saved?.changes.length || saved.blocked) return

  const accepted = new Map()
  let blocked = null
  let interrupted = null
  for (const edit of saved.changes) {
    try {
      if (!navigator.onLine || rememberedAccountId() !== accountId) break
      const recordId = await result(db.rpc('apply_offline_edit', {
        p_owner_id: accountId, p_edit_id: edit.id, p_operation: edit.operation, p_payload: edit.payload, p_occurred_at: edit.occurredAt,
      }))
      accepted.set(edit.id, recordId)
    } catch (error) {
      if (error.status >= 400 && error.status < 500 && error.status !== 401 && error.status !== 429) {
        blocked = {
          id: edit.id, message: error.code === 'PGRST202' ? 'Install offline-sync.sql in Supabase before syncing.' : error.message,
          rejected: error.status === 409 || /^(P0001|22...|23...)$/.test(error.code ?? ''),
        }
      } else interrupted = error
      break
    }
  }

  if (accepted.size || blocked) {
    const records = accepted.size && rememberedAccountId() === accountId ? await loadRecords() : null
    if (accepted.size && (!records || rememberedAccountId() !== accountId)) return
    await updateCopy(accountId, (previous) => {
      if (!previous || rememberedAccountId() !== accountId) return previous
      const changes = previous.changes.filter((edit) => !accepted.has(edit.id))
      const mappings = { ...previous.resolved }
      for (const [id, recordId] of accepted) if (recordId != null) mappings[`pending:${id}`] = recordId
      const references = new Set(changes.flatMap(({ payload }) => [payload.p_sale_id, payload.p_bill_id]))
      const resolved = Object.fromEntries(Object.entries(mappings).filter(([id]) => references.has(id)))
      return { ...previous, records: records ?? previous.records, syncedAt: records ? Date.now() : previous.syncedAt, changes, resolved,
        blocked: blocked && changes.some(({ id }) => id === blocked.id) ? blocked : null }
    })
  }
  if (interrupted) throw interrupted
}

export function syncOfflineEdits(accountId) {
  if (!syncing.has(accountId)) {
    const work = () => drainEdits(accountId)
    const pending = navigator.locks ? navigator.locks.request(keyFor(accountId), work) : work()
    syncing.set(accountId, pending.finally(() => syncing.delete(accountId)))
  }
  return syncing.get(accountId)
}
