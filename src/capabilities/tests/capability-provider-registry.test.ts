import { describe, it } from 'node:test'
import { strict as assert } from 'node:assert'
import { ObjectKind } from '@pragmatic-tech-ai/pragmatic-app-host'
import { CapabilityFailure, CapabilityKind, CapabilityState, CapabilityStatus, CapabilityProviderUnavailableError, type CapabilityDeclaration, type CapabilityTarget, type ICapabilityProvider } from '../capability.js'
import { CapabilityProviderRegistry } from '../capability-provider-registry.js'

/** A reference provider for one kind: records every procure/teardown and serves a programmable status, so the
 *  registry, the lifecycle verbs and the status invariant can be exercised without a real cloud backend. */
class FakeProvider implements ICapabilityProvider
{
    public readonly Procured: CapabilityDeclaration[] = []
    public readonly TornDown: CapabilityTarget[] = []
    private state: CapabilityState = CapabilityState.Ready

    public constructor(public readonly Kind: CapabilityKind)
    {
    }

    public Serves(state: CapabilityState): FakeProvider
    {
        this.state = state
        return this
    }

    public async Procure(declaration: CapabilityDeclaration, _target: CapabilityTarget): Promise<CapabilityStatus>
    {
        this.Procured.push(declaration)
        return CapabilityStatus.Of(this.Kind, this.state)
    }

    public async Status(_target: CapabilityTarget): Promise<CapabilityStatus>
    {
        return CapabilityStatus.Of(this.Kind, this.state)
    }

    public async Teardown(target: CapabilityTarget): Promise<void>
    {
        this.TornDown.push(target)
    }
}

const Target: CapabilityTarget = { Kind: ObjectKind.Hive, Id: 'hive-1', Location: 'eu' }

function Declaration(kind: CapabilityKind): CapabilityDeclaration
{
    return { Kind: kind, Settings: { host: 'acme.example.com' } }
}

describe('CapabilityProviderRegistry', () =>
{
    it('resolves a provider by its kind', () =>
    {
        const ingress = new FakeProvider(CapabilityKind.Ingress)
        const persistence = new FakeProvider(CapabilityKind.Persistence)
        const registry = new CapabilityProviderRegistry([ingress, persistence])
        assert.equal(registry.ProviderFor(CapabilityKind.Ingress, Target), ingress)
        assert.equal(registry.ProviderFor(CapabilityKind.Persistence, Target), persistence)
    })

    it('fails closed for a kind with no registered provider', () =>
    {
        const registry = new CapabilityProviderRegistry([new FakeProvider(CapabilityKind.Ingress)])
        assert.throws(() => registry.ProviderFor(CapabilityKind.Graph, Target), (error: unknown) =>
        {
            assert.ok(error instanceof CapabilityProviderUnavailableError)
            assert.equal(error.Kind, CapabilityKind.Graph)
            return true
        })
    })

    it('refuses two providers for the same kind', () =>
    {
        assert.throws(() => new CapabilityProviderRegistry([new FakeProvider(CapabilityKind.Ingress), new FakeProvider(CapabilityKind.Ingress)]))
    })

    it('procures through the resolved provider, and a second identical procure stays idempotent at the contract', async () =>
    {
        const ingress = new FakeProvider(CapabilityKind.Ingress)
        const registry = new CapabilityProviderRegistry([ingress])
        const provider = registry.ProviderFor(CapabilityKind.Ingress, Target)
        const first = await provider.Procure(Declaration(CapabilityKind.Ingress), Target)
        const again = await provider.Procure(Declaration(CapabilityKind.Ingress), Target)
        assert.equal(first.State, CapabilityState.Ready)
        assert.equal(again.State, CapabilityState.Ready)
        assert.equal(first.Failure, null)
        assert.equal(ingress.Procured.length, 2)
    })

    it('reports a procuring pass as retryable and tears down through the provider', async () =>
    {
        const persistence = new FakeProvider(CapabilityKind.Persistence).Serves(CapabilityState.Procuring)
        const registry = new CapabilityProviderRegistry([persistence])
        const provider = registry.ProviderFor(CapabilityKind.Persistence, Target)
        assert.equal((await provider.Procure(Declaration(CapabilityKind.Persistence), Target)).State, CapabilityState.Procuring)
        await provider.Teardown(Target)
        assert.deepEqual(persistence.TornDown, [Target])
    })
})

describe('CapabilityStatus', () =>
{
    it('builds a non-failed status with no failure code', () =>
    {
        const status = CapabilityStatus.Of(CapabilityKind.Ingress, CapabilityState.Ready)
        assert.equal(status.State, CapabilityState.Ready)
        assert.equal(status.Failure, null)
    })

    it('refuses a Failed state without a code, and FailedWith carries one (the invariant)', () =>
    {
        assert.throws(() => CapabilityStatus.Of(CapabilityKind.Ingress, CapabilityState.Failed))
        const failed = CapabilityStatus.FailedWith(CapabilityKind.Ingress, CapabilityFailure.NotReady)
        assert.equal(failed.State, CapabilityState.Failed)
        assert.equal(failed.Failure, CapabilityFailure.NotReady)
    })
})
