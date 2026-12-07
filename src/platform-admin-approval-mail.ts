import { AutomationLinks, CatalogueConsole, type AutomationGateOptions, type IApprovalNotifier } from '@pragmatic-tech-ai/pragmatic-app-host'
import { ApprovalMailNotifier, RecipientList, SmtpMailSender, SmtpSettings, type IMailSender } from '@pragmatic-tech-ai/pragmatic-mail'

/** The approval email settings are set only in part, or one of them is malformed: names settings, never a value (and
 *  never the password, which no error of the settings reader carries). A startup configuration error. */
export class ApprovalMailSettingsError extends Error
{
    private static readonly ErrorName = 'ApprovalMailSettingsError'

    public constructor(message: string)
    {
        super(message)
        this.name = ApprovalMailSettingsError.ErrorName
    }
}

/**
 * The `approvalEmail` option of the platform admin console (Lane F2): when an agent's request is queued for approval,
 * the configured recipients are mailed over SMTP (best effort, after the 202; the Approvals badge and page stay the
 * durable signal). Optional as a group: none set turns approval email off (one startup line says so); a part of the
 * group refuses the start, naming the missing settings; all set builds the mail notifier over an SMTP sender, the
 * password read from its secret file. Also composes the automation gate's options: the platform console kind, the
 * per-approval link over the console's public URL, and the notifier.
 */
export class PlatformAdminApprovalMail
{
    public static readonly HostEnvVar = 'PRAGMATIC_ADMIN_SMTP_HOST'
    public static readonly PortEnvVar = 'PRAGMATIC_ADMIN_SMTP_PORT'
    public static readonly TlsEnvVar = 'PRAGMATIC_ADMIN_SMTP_TLS'
    public static readonly UserEnvVar = 'PRAGMATIC_ADMIN_SMTP_USER'
    public static readonly PasswordFileEnvVar = 'PRAGMATIC_ADMIN_SMTP_PASSWORD_FILE'
    public static readonly FromEnvVar = 'PRAGMATIC_ADMIN_SMTP_FROM'
    public static readonly CaFileEnvVar = 'PRAGMATIC_ADMIN_SMTP_CA_FILE'
    public static readonly NotifyToEnvVar = 'PRAGMATIC_ADMIN_APPROVAL_NOTIFY_TO'
    /** The console as the mail names it. */
    public static readonly ConsoleTitle = 'Pragmatic platform admin'
    /** The settings that must all be set for approval email to be on (the CA file is optional). */
    public static readonly Required: readonly string[] = [
        PlatformAdminApprovalMail.HostEnvVar, PlatformAdminApprovalMail.PortEnvVar, PlatformAdminApprovalMail.TlsEnvVar,
        PlatformAdminApprovalMail.UserEnvVar, PlatformAdminApprovalMail.PasswordFileEnvVar, PlatformAdminApprovalMail.FromEnvVar,
        PlatformAdminApprovalMail.NotifyToEnvVar,
    ]
    /** Every setting of the group. */
    public static readonly Settings: readonly string[] = [...PlatformAdminApprovalMail.Required, PlatformAdminApprovalMail.CaFileEnvVar]
    private static readonly OffLine = 'approval email: off (no SMTP settings)'
    private static readonly OnPrefix = 'approval email: on ('
    private static readonly OnInfix = ', '
    private static readonly OnSuffix = ' recipients)'
    private static readonly OneRecipientSuffix = ' recipient)'
    private static readonly MissingPrefix = 'Approval email is set only in part: set every one of its settings or none. Missing: '
    private static readonly MissingSeparator = ', '
    private static readonly InvalidPrefix = 'Approval email setting refused: '
    private static readonly NoText = ''

    private constructor(
        /** The approval-queued notifier, or undefined when approval email is off. */
        public readonly Notifier: IApprovalNotifier | undefined,
        /** The one line the start logs about approval email (never the password, user or recipient addresses). */
        public readonly StartupLine: string)
    {
        Object.freeze(this)
    }

    /** The option from the environment. `senderOf` builds the sender over the settings (the SMTP sender by default). */
    public static Of(env: NodeJS.ProcessEnv, senderOf: (settings: SmtpSettings) => IMailSender = settings => new SmtpMailSender(settings)): PlatformAdminApprovalMail
    {
        const M = PlatformAdminApprovalMail
        if (M.Settings.every(name => M.Value(env, name) === undefined))
        {
            return new PlatformAdminApprovalMail(undefined, M.OffLine)
        }
        const missing = M.Required.filter(name => M.Value(env, name) === undefined)
        if (missing.length > 0)
        {
            throw new ApprovalMailSettingsError(M.MissingPrefix + missing.join(M.MissingSeparator))
        }
        let settings: SmtpSettings
        let recipients: RecipientList
        try
        {
            const ca = M.Value(env, M.CaFileEnvVar)
            settings = SmtpSettings.FromValues({
                Host: M.Value(env, M.HostEnvVar) as string,
                Port: M.Value(env, M.PortEnvVar) as string,
                Tls: M.Value(env, M.TlsEnvVar) as string,
                User: M.Value(env, M.UserEnvVar) as string,
                PasswordFile: M.Value(env, M.PasswordFileEnvVar) as string,
                From: M.Value(env, M.FromEnvVar) as string,
                ...(ca === undefined ? {} : { CaFile: ca }),
            })
            recipients = RecipientList.Parse(M.Value(env, M.NotifyToEnvVar) as string)
        }
        catch (err)
        {
            // The mail package's messages name the field (and a file path or a recipient position), never the password.
            throw new ApprovalMailSettingsError(M.InvalidPrefix + (err instanceof Error ? err.message : String(err)))
        }
        const count = recipients.Addresses.length
        const line = M.OnPrefix + settings.toString() + M.OnInfix + String(count) + (count === 1 ? M.OneRecipientSuffix : M.OnSuffix)
        return new PlatformAdminApprovalMail(new ApprovalMailNotifier(senderOf(settings), recipients, M.ConsoleTitle), line)
    }

    /** The automation gate's options: the platform console kind (the notices name it), the per-approval link over the
     *  console's public URL when there is one (operator sign-in on), and the notifier when approval email is on. */
    public GateOptions(publicUrl: string | undefined): AutomationGateOptions
    {
        return {
            Console: CatalogueConsole.Platform,
            ...(publicUrl === undefined ? {} : { Links: new AutomationLinks(publicUrl) }),
            ...(this.Notifier === undefined ? {} : { Notifier: this.Notifier }),
        }
    }

    private static Value(env: NodeJS.ProcessEnv, name: string): string | undefined
    {
        const value = env[name]?.trim() ?? PlatformAdminApprovalMail.NoText
        return value === PlatformAdminApprovalMail.NoText ? undefined : value
    }
}
