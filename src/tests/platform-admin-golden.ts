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
     *  IdP), including its issuerBase/operatorGroup/groupsClaim parent-link settings (T-B5); the descriptor's option
     *  groups are part of the signed descriptor, so adding those settings re-pins it. */
    public static readonly Digest = 'sha256:fed8fa957e2729ccfc4aa569e5b93f82a2e942305933872045dd1a3c8902f75f'
}
