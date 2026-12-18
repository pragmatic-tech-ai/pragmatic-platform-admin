import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The one pin of the platform admin image's golden component descriptor: its fixture file and content digest, which
 * every descriptor test checks against. The descriptor carries the package version, so every release re-pins both.
 */
export class PlatformAdminGolden
{
    public static readonly Fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pragmatic-platform-admin.component.json')
    /** At 0.1.35 with the parentIdp provisioning option group (T-B2: the provisioning seam into the public/parent
     *  IdP), including publicIssuerBase (T-B4: the browser-facing issuer base used to build both the hyperscaler broker
     *  callback and the parent-link issuer) and the operatorGroup/groupsClaim parent-link settings (T-B5); the
     *  descriptor's option groups are part of the signed descriptor, so adding those settings re-pins it.
     *  Regenerated on the device (PRAGMATIC_UPDATE_GOLDEN=1) after the cross-lane reconciliation. */
    public static readonly Digest = 'sha256:f4e30b547c6c1b7483a988a33d0c03828cddc3ff9ff2363ad934c182013f1cd4'
}
