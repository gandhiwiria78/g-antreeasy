import { ipcMain } from 'electron'
import { IPC, type IpcResult } from '@shared/api'
import type { Role } from '@shared/types'
import { loadConfig } from '../config'
import { describeDbError, getPool } from '../db/pool'
import { login, logout, operatorStatus, requireOperator } from '../users'
import * as queue from './service'

function requireRole(...roles: Role[]): void {
  const role = loadConfig().role
  if (!role || !roles.includes(role)) {
    throw new queue.QueueError(`Aksi ini tidak tersedia untuk peran ${role ?? '(belum diatur)'}.`)
  }
}

async function callerContext(): Promise<queue.CallerContext> {
  requireRole('CALLER')
  const { counterId } = loadConfig()
  if (!counterId) throw new queue.QueueError('Loket PC ini belum diatur di Setup.')
  return { counterId, userId: await requireOperator(getPool()) }
}

function handle<A extends unknown[], T>(channel: string, fn: (...args: A) => Promise<T>): void {
  ipcMain.handle(channel, async (_e, ...args): Promise<IpcResult<T>> => {
    try {
      return { ok: true, data: await fn(...(args as A)) }
    } catch (err) {
      if (!(err instanceof queue.QueueError)) console.error(`[queue] ${channel}:`, err)
      return { ok: false, error: err instanceof queue.QueueError ? err.message : describeDbError(err) }
    }
  })
}

export function registerQueueIpc(): void {
  handle(IPC.queueServices, () => queue.listServices(getPool()))
  handle(IPC.queueSnapshot, () => queue.getSnapshot(getPool()))
  handle(IPC.queueSkipped, async () => queue.listSkipped(getPool(), (await callerContext()).counterId))

  handle(IPC.queueTake, async (serviceId: number) => {
    requireRole('DISPLAY', 'ADMIN')
    return queue.takeTicket(getPool(), serviceId)
  })

  handle(IPC.queueCallNext, async () => queue.callNext(getPool(), await callerContext()))
  handle(IPC.queueCallTicket, async (ticketId: number) =>
    queue.callTicket(getPool(), await callerContext(), ticketId)
  )
  handle(IPC.queueRecall, async () => queue.recall(getPool(), await callerContext()))
  handle(IPC.queueServe, async () => queue.startServing(getPool(), await callerContext()))
  handle(IPC.queueFinish, async () => queue.finish(getPool(), await callerContext()))
  handle(IPC.queueSkip, async () => queue.skip(getPool(), await callerContext()))

  // Login petugas di PC pemanggil.
  handle(IPC.operatorStatus, async () => {
    requireRole('CALLER')
    return operatorStatus(getPool())
  })
  handle(IPC.operatorLogin, async (username: string, password: string) => {
    requireRole('CALLER')
    return login(getPool(), username, password)
  })
  handle(IPC.operatorLogout, async () => logout())
}
