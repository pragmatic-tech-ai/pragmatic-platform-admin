import type { DialogService } from '@pragmatic-tech-ai/mural/framework/shell/services/dialog-service.js'
import { PortalDialogViewModel } from '../../shell/portal-dialog-view-model.js'
import type { PortalSessionService } from '../../shell/portal-session-service.js'

// Refuse an approval: a required reason of 1-500 characters. Confirm is blocked outside that range; the submitted value
// is the trimmed reason (the page sends it to the control plane, so a 409 refreshes the list there).
export class RefuseApprovalDialogViewModel extends PortalDialogViewModel<string>
{
    private static readonly ReasonProperty = 'Reason'
    private static readonly ReasonMin = 1
    private static readonly ReasonMax = 500
    private static readonly NoText = ''

    private reason = RefuseApprovalDialogViewModel.NoText

    public constructor(session: PortalSessionService, dialogs: DialogService)
    {
        super(session, dialogs)
    }

    public get Reason(): string
    {
        return this.reason
    }

    public set Reason(value: string)
    {
        this.SetField(RefuseApprovalDialogViewModel.ReasonProperty, this.reason, value, v => { this.reason = v })
    }

    protected override get CanConfirm(): boolean
    {
        const length = this.reason.trim().length
        return length >= RefuseApprovalDialogViewModel.ReasonMin && length <= RefuseApprovalDialogViewModel.ReasonMax
    }

    protected override async SubmitCore(): Promise<string>
    {
        return this.reason.trim()
    }
}
