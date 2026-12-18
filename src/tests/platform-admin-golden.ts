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
     *  IdP); the descriptor's option groups are part of the signed descriptor, so adding parentIdp re-pins it. */
    public static readonly Digest = 'sha256:1ffe2011e3f2b27717f457f9f032f15a1c3a8943699778dc3ae89a85d9c22447'
}
