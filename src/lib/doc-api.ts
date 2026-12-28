import { createServerFn } from '@tanstack/react-start'
import { context } from '../server/context'
import { WorkspaceError } from '../server/domain/workspaces'
import { docAction } from '../server/domain/docs'
import { docRequest, targetRequest } from './docs'
import { linkTargets } from '../server/domain/wiki'
export const changeDoc = createServerFn({ method: 'POST' })
  .validator(docRequest)
  .handler(async ({ data }) => {
    try {
      return await docAction(context(), data)
    } catch (error) {
      // Database errors include the statement and its values.
      return {
        error: error instanceof WorkspaceError ? error.message : 'Could not save your changes.',
      }
    }
  })

export const getTargets = createServerFn({ method: 'GET' })
  .validator(targetRequest)
  .handler(({ data }) => linkTargets(context(), data.workspaceId, data.projectId))

import { sketchRequest } from './sketch'
import { sketches } from '../server/domain/sketches'
export const changeSketch = createServerFn({ method: 'POST' })
  .validator(sketchRequest)
  .handler(async ({ data }) => {
    try {
      return { item: await sketches(context(), data) }
    } catch (error) {
      return {
        error:
          error instanceof WorkspaceError ? error.message : 'Could not open or save the sketch.',
      }
    }
  })
import { vaultRequest } from './vault'
import { projectVault } from '../server/domain/vault'
export const transferVault = createServerFn({ method: 'POST' })
  // Images are sent next to the request, because server functions cannot serialize bytes.
  .validator((form: FormData) => {
    const uploads = new Map<string, File>()
    for (const [key, value] of form) if (value instanceof File) uploads.set(key, value)
    return { request: vaultRequest.parse(JSON.parse(String(form.get('request')))), uploads }
  })
  .handler(async ({ data: { request, uploads } }) => {
    try {
      return { entries: await projectVault(context(), request, uploads) }
    } catch (error) {
      return {
        error: error instanceof WorkspaceError ? error.message : 'Could not transfer the vault.',
      }
    }
  })
