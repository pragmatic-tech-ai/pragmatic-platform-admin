import type { DialogService } from '@pragmatic-tech-ai/mural/framework/shell/services/dialog-service.js'
import { PortalDialogViewModel } from '../../shell/portal-dialog-view-model.js'
import type { PortalSessionService } from '../../shell/portal-session-service.js'

// Approve an approval: one click to confirm. It carries no input and performs no call itself (the page approves through
// the control plane, so a 409 refreshes the list there); confirming resolves the dialog with true.
export class ApproveApprovalDialogViewModel extends PortalDialogViewModel<boolean>
{
    public constructor(session: PortalSessionService, dialogs: DialogService)
    {
        super(session, dialogs)
    }

    protected override get CanConfirm(): boolean
    {
        return true
    }

    protected override async SubmitCore(): Promise<boolean>
    {
        return true
    }
}
