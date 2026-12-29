import type { DialogService } from '@pragmatic-tech-ai/mural/framework/shell/services/dialog-service.js'
import { PortalDialogViewModel } from '../../shell/portal-dialog-view-model.js'
import type { PortalSessionService } from '../../shell/portal-session-service.js'
import type { AddTemplateSourceInput } from '../../portal-types.js'

// Add template source: a configured OCI source the library reads alongside the built-in global and org-catalog
// sources. An id, a display name, the registry endpoint, and optionally the NAME of a stored credential to
// authenticate with — the credential's secret value is never entered or shown here, only its reference name. The
// source is enabled by default. Returns the new source's id.
export class AddSourceDialogViewModel extends PortalDialogViewModel<string>
{
    private static readonly IdProperty = 'Id'
    private static readonly DisplayNameProperty = 'DisplayName'
    private static readonly EndpointProperty = 'Endpoint'
    private static readonly CredentialRefProperty = 'CredentialRef'
    private static readonly EnabledProperty = 'Enabled'
    private static readonly NoText = ''

    private id = AddSourceDialogViewModel.NoText
    private displayName = AddSourceDialogViewModel.NoText
    private endpoint = AddSourceDialogViewModel.NoText
    private credentialRef = AddSourceDialogViewModel.NoText
    private enabled = true

    public constructor(session: PortalSessionService, dialogs: DialogService)
    {
        super(session, dialogs)
    }

    public get Id(): string
    {
        return this.id
    }

    public set Id(value: string)
    {
        this.SetField(AddSourceDialogViewModel.IdProperty, this.id, value, v => { this.id = v })
    }

    public get DisplayName(): string
    {
        return this.displayName
    }

    public set DisplayName(value: string)
    {
        this.SetField(AddSourceDialogViewModel.DisplayNameProperty, this.displayName, value, v => { this.displayName = v })
    }

    public get Endpoint(): string
    {
        return this.endpoint
    }

    public set Endpoint(value: string)
    {
        this.SetField(AddSourceDialogViewModel.EndpointProperty, this.endpoint, value, v => { this.endpoint = v })
    }

    public get CredentialRef(): string
    {
        return this.credentialRef
    }

    public set CredentialRef(value: string)
    {
        this.SetField(AddSourceDialogViewModel.CredentialRefProperty, this.credentialRef, value, v => { this.credentialRef = v })
    }

    public get Enabled(): boolean
    {
        return this.enabled
    }

    public set Enabled(value: boolean)
    {
        this.SetField(AddSourceDialogViewModel.EnabledProperty, this.enabled, value, v => { this.enabled = v })
    }

    protected override get CanConfirm(): boolean
    {
        return this.id.trim().length > 0 && this.displayName.trim().length > 0 && this.endpoint.trim().length > 0
    }

    protected override async SubmitCore(): Promise<string>
    {
        const id = this.id.trim()
        const credentialRef = this.credentialRef.trim()
        const input: AddTemplateSourceInput =
        {
            id,
            displayName: this.displayName.trim(),
            endpoint: this.endpoint.trim(),
            enabled: this.enabled,
            ...(credentialRef.length > 0 ? { credentialRef } : {}),
        }
        await this.Session.Client.AddTemplateSource(input)
        return id
    }
}
