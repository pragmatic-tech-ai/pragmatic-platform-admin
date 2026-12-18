import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The one pin of the platform admin image's golden component descriptor: its fixture file and content digest, which
 * every descriptor test checks against. The descriptor carries the package version, so every release re-pins both.
 */
export class PlatformAdminGolden
{
    public static readonly Fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pragmatic-platform-admin.component.json')
    /** At 0.1.35 with the parentIdp provisioning option group, including its publicIssuerBase setting (T-B2 added the
     *  group — the provisioning seam into the public/parent IdP; T-B4 added publicIssuerBase, the browser-facing issuer
     *  base used to build the broker callback); the descriptor's option groups are part of the signed descriptor, so
     *  adding the setting re-pins it. */
    public static readonly Digest = 'sha256:3707d9ca93725aa746ed8471a382138ada347fa9b69399a0c3b0e9d110ebba49'
}
