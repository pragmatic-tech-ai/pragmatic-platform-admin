import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { AdminConnectInfo } from '@pragmatic-tech-ai/pragmatic-tenant-plane'
import { NoInfraTargetError } from '../no-infra-target.js'
import { RefusingEnvironmentAdmin } from '../refusing-environment-admin.js'

describe('RefusingEnvironmentAdmin', () =>
{
    it('refuses every admin verb with the no-target sentence: the platform is never an environment Owner', async () =>
    {
        const admin = RefusingEnvironmentAdmin.prototype
        const info = {} as AdminConnectInfo
        const verbs = Object.getOwnPropertyNames(admin).filter(n => n !== 'constructor')
        assert.ok(verbs.length >= 22, 'every IAdminProxy verb is implemented')
        const instance = new RefusingEnvironmentAdmin() as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>
        for (const verb of verbs)
        {
            await assert.rejects(instance[verb](info), NoInfraTargetError, verb)
        }
    })
})
