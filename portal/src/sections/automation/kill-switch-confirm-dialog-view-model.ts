import type { DialogService } from '@pragmatic-tech-ai/mural/framework/shell/services/dialog-service.js'
import { PortalDialogViewModel } from '../../shell/portal-dialog-view-model.js'
import type { PortalSessionService } from '../../shell/portal-session-service.js'

// Confirms turning automation off (the kill switch). It states the consequence in its view and resolves with true when
// the operator confirms; the page then flips the switch locally (the change takes effect on Save).
export class KillSwitchConfirmDialogViewModel extends PortalDialogViewModel<boolean>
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
