// ApprovalsModule - the Approvals section as a ShellModule. One capability
// (rail entry) backed by ApprovalsSectionService, which presents the Supervised
// approval queue and an approval's detail in the shell's content region; the
// section's views merge in from ApprovalsResources. The rail hides this section
// from a read-only operator (ApprovalsSectionService.RequiresOperator).

import ApprovalsSectionService from "./approvals-section-service.js"
import ApprovalsResources from "./approvals.resources.mu.js"

shell module ApprovalsModule [ Name = "Approvals" ] {
    .services: {
        ApprovalsSectionService
    }

    Capability [ Name = "Approvals", Icon = @ApprovalsIcon, ServiceKey = ApprovalsSectionService ]

    resources: {
        merge ApprovalsResources
    }
}
