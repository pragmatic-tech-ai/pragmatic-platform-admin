import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The one pin of the platform admin image's golden component descriptor: its fixture file and content digest, which
 * every descriptor test checks against. The descriptor carries the package version, so every release re-pins both.
 */
export class PlatformAdminGolden
{
    public static readonly Fixture = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pragmatic-platform-admin.component.json')
    /** At 0.1.20 (C5.3/D40: the slim image's descriptor — infraTarget default `none`, the retired `kubeconfig` and `desktopTenantPlaneUrl` settings dropped). */
    public static readonly Digest = 'sha256:85e3ffc184d631194c50f7c0eaab7c5706fc24b6258c16dfcf32e01a864460d0'
}
