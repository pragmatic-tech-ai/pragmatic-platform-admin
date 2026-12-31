import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { HiveLevel } from '@pragmatic-tech-ai/pragmatic-customer-api-contract'
import { IntentActionKind, type IntentAction } from '@pragmatic-tech-ai/pragmatic-hive-protocol'
import { IntentPublisher } from '../intent-publisher.js'
import type { PlatformHiveRecord } from '../../platform-records.js'

describe('IntentPublisher.AcceptsAction', () =>
{
    const PublicKey = 'ed25519:test-key'
    const Hosted = { id: 'h', tenantId: 't', displayName: 'H', level: HiveLevel.Hosted, publicKey: PublicKey } as PlatformHiveRecord
    const Enrolled = { id: 'e', tenantId: 't', displayName: 'E', level: HiveLevel.Enrolled, publicKey: PublicKey } as PlatformHiveRecord
    const PushInstalledHosted = { id: 'p', tenantId: 't', displayName: 'P', level: HiveLevel.Hosted } as PlatformHiveRecord

    function Action(kind: IntentActionKind): IntentAction
    {
        return { Kind: kind } as IntentAction
    }

    it('an enrolled Hosted hive accepts a create/update/delete-environment and create-graph action (its console owns environments and their graphs)', () =>
    {
        for (const kind of [IntentActionKind.CreateEnvironment, IntentActionKind.UpdateEnvironment, IntentActionKind.DeleteEnvironment, IntentActionKind.CreateGraph])
        {
            assert.equal(IntentPublisher.AcceptsAction(Hosted, Action(kind)), true, kind)
        }
    })

    it('an enrolled Hosted hive accepts a deploy-template action (the agent pulls and installs it, as it pulls create-environment)', () =>
    {
        assert.equal(IntentPublisher.AcceptsAction(Hosted, Action(IntentActionKind.DeployTemplate)), true)
    })

    it('an enrolled Hosted hive accepts an undeploy-template action (the agent pulls and uninstalls it, the mirror of deploy-template)', () =>
    {
        assert.equal(IntentPublisher.AcceptsAction(Hosted, Action(IntentActionKind.UndeployTemplate)), true)
    })

    it('a push-installed Hosted hive (no key) refuses a deploy-template action, like an environment one', () =>
    {
        assert.equal(IntentPublisher.AcceptsAction(PushInstalledHosted, Action(IntentActionKind.DeployTemplate)), false)
    })

    it('an enrolled Hosted hive refuses a component or repair action (those reach a Hosted hive by push)', () =>
    {
        assert.equal(IntentPublisher.AcceptsAction(Hosted, Action(IntentActionKind.ComponentAtVersion)), false)
        assert.equal(IntentPublisher.AcceptsAction(Hosted, Action(IntentActionKind.Repair)), false)
        assert.equal(IntentPublisher.AcceptsAction(Hosted, Action(IntentActionKind.Rotate)), false)
    })

    it('a push-installed Hosted hive (no key) refuses even an environment action', () =>
    {
        assert.equal(IntentPublisher.AcceptsAction(PushInstalledHosted, Action(IntentActionKind.CreateEnvironment)), false)
    })

    it('an Enrolled hive accepts every action kind, as before', () =>
    {
        assert.equal(IntentPublisher.AcceptsAction(Enrolled, Action(IntentActionKind.ComponentAtVersion)), true)
        assert.equal(IntentPublisher.AcceptsAction(Enrolled, Action(IntentActionKind.CreateEnvironment)), true)
    })
})
