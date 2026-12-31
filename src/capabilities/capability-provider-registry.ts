import { CapabilityProviderUnavailableError, type CapabilityKind, type CapabilityTarget, type ICapabilityProvider, type ICapabilityProviderRegistry } from './capability.js'

/**
 * The default capability provider registry: one provider per `CapabilityKind`, resolved by kind. Built from a
 * list of providers with a duplicate-kind check (the `RealmSecretsHome` construction pattern), so a kind can
 * never be served by two providers. A kind with no provider fails closed via
 * `CapabilityProviderUnavailableError`. `target` is accepted on `ProviderFor` for a future per-target adapter
 * selection; this increment selects by kind alone.
 */
export class CapabilityProviderRegistry implements ICapabilityProviderRegistry
{
    private readonly providers: ReadonlyMap<CapabilityKind, ICapabilityProvider>

    public constructor(providers: readonly ICapabilityProvider[])
    {
        const byKind = new Map<CapabilityKind, ICapabilityProvider>()
        for (const provider of providers)
        {
            if (byKind.has(provider.Kind))
            {
                throw new Error(CapabilityProviderRegistry.DuplicateMessage + provider.Kind)
            }
            byKind.set(provider.Kind, provider)
        }
        this.providers = byKind
    }

    public ProviderFor(kind: CapabilityKind, _target: CapabilityTarget): ICapabilityProvider
    {
        const provider = this.providers.get(kind)
        if (provider === undefined)
        {
            throw new CapabilityProviderUnavailableError(kind)
        }
        return provider
    }

    private static readonly DuplicateMessage = 'two capability providers registered for the same kind: '
}
